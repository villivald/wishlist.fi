import SwiftUI
import UniformTypeIdentifiers

// The extension has no API, session credential or network client.
final class ShareViewController: UIViewController {
  private let model = ShareModel()

  override func viewDidLoad() {
    super.viewDidLoad()
    let content = UIHostingController(rootView: ShareView(model: model) { [weak self] in
      self?.extensionContext?.completeRequest(returningItems: nil)
    })
    addChild(content)
    content.view.frame = view.bounds
    content.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(content.view)
    content.didMove(toParent: self)
    Task {
      await model.load(extensionContext?.inputItems as? [NSExtensionItem] ?? [])
    }
  }
}

@MainActor
private final class ShareModel: ObservableObject {
  enum Screen { case loading, review, saving, saved, invalid, occupied, unavailable }
  @Published var screen = Screen.loading
  private(set) var draft: ShareInbox.Draft?
  private var token: UUID?
  private var finnish = Locale.preferredLanguages.first?.hasPrefix("fi") == true

  func text(_ en: String, _ fi: String) -> String { finnish ? fi : en }

  func load(_ items: [NSExtensionItem]) async {
    let read = Task.detached { try ShareInbox()?.current() }
    guard let state = try? await read.value else { screen = .unavailable; return }
    token = state.token
    finnish = state.locale == "fi"
    guard state.draft == nil else { screen = .occupied; return }
    let attachments = items.flatMap { $0.attachments ?? [] }
    guard attachments.count == 1, let provider = attachments.first else { screen = .invalid; return }
    let title = items.first?.attributedTitle?.string ?? ""
    if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
      // Request the concrete format if available. Photos generally supplies a file,
      // but apps sharing a UIImage can provide only an in-memory representation.
      let type = provider.registeredTypeIdentifiers.first {
        UTType($0)?.conforms(to: .image) == true
      } ?? UTType.image.identifier
      if type == UTType.image.identifier {
        // A generic public.image file can contain a serialized UIImage rather
        // than image bytes. Ask iOS to deliver the typed item itself.
        provider.loadItem(forTypeIdentifier: type, options: nil) { item, _ in
          let photo = try? Self.prepare(item)
          Task { @MainActor in self.receive(try? ShareInbox.Draft(photo: photo)) }
        }
      } else {
        provider.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
          // The file is valid only inside this callback. Never retry a rejected
          // file as a bitmap, which could bypass the source-size check.
          let photo = url.flatMap { try? Self.prepare($0) }
          Task { @MainActor in self.receive(try? ShareInbox.Draft(photo: photo)) }
        }
      }
    } else if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
      provider.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { value, _ in
        let url = value as? URL
        Task { @MainActor in
          self.receive(try? ShareInbox.Draft(title: title, link: url))
        }
      }
    } else {
      screen = .invalid
    }
  }

  nonisolated static func prepare(_ item: NSSecureCoding?) throws -> (data: Data, ext: String) {
    if let url = item as? URL { return try prepare(url) }
    let bytes: Data
    if let data = item as? Data {
      bytes = data
    } else if let image = item as? UIImage, image.images == nil, let cg = image.cgImage,
              cg.width <= 16384, cg.height <= 16384, cg.width * cg.height <= 12_000_000,
              let data = image.pngData() {
      bytes = data
    } else {
      throw ShareInbox.Failure.invalid
    }
    guard (1...20 * 1024 * 1024).contains(bytes.count) else { throw ShareInbox.Failure.invalid }
    return try PhotoPreparation.encode(bytes, maxBytes: 3 * 1024 * 1024)
  }

  nonisolated static func prepare(_ url: URL) throws -> (data: Data, ext: String) {
    let attributes = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
    guard url.isFileURL, attributes.isRegularFile == true, let size = attributes.fileSize,
          (1...20 * 1024 * 1024).contains(size) else { throw ShareInbox.Failure.invalid }
    return try PhotoPreparation.encode(url, maxBytes: 3 * 1024 * 1024)
  }

  func receive(_ value: ShareInbox.Draft?) {
    draft = value
    screen = value == nil ? .invalid : .review
  }

  func save() {
    guard screen == .review, let token, let draft, let inbox = ShareInbox() else { return }
    screen = .saving
    Task {
      do {
        try await Task.detached { try inbox.put(draft, token: token) }.value
        screen = .saved
      } catch ShareInbox.Failure.occupied {
        screen = .occupied
      } catch {
        screen = .unavailable
      }
    }
  }
}

private struct ShareView: View {
  @ObservedObject var model: ShareModel
  let close: () -> Void
  @Environment(\.colorScheme) var scheme
  @Environment(\.dynamicTypeSize) var size
  private let yellow = Color(red: 1, green: 0.86, blue: 0.21)
  private let ink = Color(red: 0.16, green: 0.15, blue: 0.2)

  var body: some View {
    let t = model.text
    let done = model.screen == .saved
    ScrollView {
      VStack(alignment: .leading, spacing: 22) {
        let layout = size.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout())
        layout {
          Label("Wishlist", systemImage: "heart.fill").font(.headline)
          if !size.isAccessibilitySize { Spacer() }
          Button(done ? t("Done", "Valmis") : t("Cancel", "Peruuta"), action: close)
            .frame(minHeight: 44).disabled(model.screen == .saving)
        }
        Text(done ? t("Draft saved", "Luonnos tallennettu") : t("Save a wish idea", "Tallenna toiveidea"))
          .font(.system(.largeTitle, design: .serif).bold()).accessibilityAddTraits(.isHeader)
        switch model.screen {
        case .loading, .saving:
          ProgressView().frame(maxWidth: .infinity)
        case .review:
          if let draft = model.draft {
            if let link = draft.link {
              Label(URL(string: link)?.host ?? link, systemImage: "link").font(.headline)
              if !draft.title.isEmpty { Text(draft.title) }
              Text(link).font(.footnote).foregroundStyle(.secondary).textSelection(.enabled)
            } else if let bytes = draft.photo, let image = UIImage(data: bytes) {
              Image(uiImage: image).resizable().scaledToFit().frame(maxHeight: 210)
                .clipShape(RoundedRectangle(cornerRadius: 16)).accessibilityLabel(t("One photo", "Yksi kuva"))
            }
            Label(t("Only on this iPhone for 24 hours. Choose a list later in Wishlist.",
                    "Vain tällä iPhonella 24 tunnin ajan. Valitse lista myöhemmin Wishlistissä."), systemImage: "lock")
            Button(action: model.save) {
              Text(t("Save draft", "Tallenna luonnos")).font(.headline).foregroundStyle(ink)
                .frame(maxWidth: .infinity, minHeight: 50).padding(.vertical, 4)
                .background(yellow, in: RoundedRectangle(cornerRadius: 14))
            }
          }
        case .saved:
          Label(t("Open Wishlist to choose a list and finish your wish.",
                  "Avaa Wishlist, valitse lista ja viimeistele toive."), systemImage: "checkmark.circle")
        case .invalid:
          Text(t("Share one web link or one still HEIC, JPEG, PNG or WebP photo up to 20 MB.",
                 "Jaa yksi verkkolinkki tai yksi enintään 20 Mt:n HEIC-, JPEG-, PNG- tai WebP-kuva."))
        case .occupied:
          Text(t("Finish or discard the previous draft in Wishlist first.",
                 "Viimeistele tai hylkää aiempi luonnos ensin Wishlistissä."))
        case .unavailable:
          Text(t("Open Wishlist and sign in, then try sharing again.",
                 "Avaa Wishlist ja kirjaudu sisään. Yritä sitten jakaa uudelleen."))
        }
      }
      .padding(22)
    }
    .foregroundStyle(scheme == .dark ? .white : ink)
    .tint(scheme == .dark ? yellow : ink)
    .background((scheme == .dark ? Color(white: 0.13) : Color(red: 0.98, green: 0.97, blue: 0.94)).ignoresSafeArea())
    .interactiveDismissDisabled(model.screen == .saving)
  }
}
