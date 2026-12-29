import Foundation

// Only an opaque installation token crosses into the extension. The app
// keeps its account binding in its own container, alongside device settings.
struct ShareInbox {
  enum Failure: Error { case unavailable, occupied, invalid }
  struct Draft: Codable {
    let id: UUID
    let created: Date
    var expires: Date { created.addingTimeInterval(24 * 60 * 60) }
    let title: String
    let link: String?
    let photo: Data?
    let ext: String?

    init(title: String = "", link: URL? = nil, photo: (data: Data, ext: String)? = nil,
         now: Date = Date()) throws {
      guard (link == nil) != (photo == nil) else { throw Failure.invalid }
      if let link {
        guard ["http", "https"].contains(link.scheme?.lowercased() ?? ""),
              let host = link.host, !host.isEmpty, link.user == nil, link.password == nil,
              link.absoluteString.utf8.count <= 2048 else { throw Failure.invalid }
      }
      if let photo {
        guard !photo.data.isEmpty, photo.data.count <= 3 * 1024 * 1024,
              ["png", "jpg"].contains(photo.ext) else { throw Failure.invalid }
      }
      self.id = UUID()
      self.created = now
      self.link = link?.absoluteString
      let clean = title.trimmingCharacters(in: .whitespacesAndNewlines)
      var shortened = ""
      for character in clean {
        guard shortened.utf16.count + character.utf16.count <= 200 else { break }
        shortened.append(character)
      }
      self.title = shortened
      self.photo = photo?.data
      self.ext = photo?.ext
    }
  }

  struct State: Codable {
    var token: UUID
    var locale: String
    var draft: Draft?
  }

  let directory: URL
  init(directory: URL) { self.directory = directory }
  init?() {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "WishlistShareGroup") as? String,
          let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    self.init(directory: url)
  }

  // Coordinate both processes, including the final token check after a
  // potentially slow Photos download, with a single atomic replacement.
  private func change(now: Date, _ update: (inout State?) throws -> Void) throws -> State? {
    let file = directory.appendingPathComponent("WishlistInbox.plist")
    var error: NSError?
    var outcome: Result<State?, Error>?
    NSFileCoordinator().coordinate(writingItemAt: file, options: .forReplacing, error: &error) { url in
      outcome = Result {
        let exists = FileManager.default.fileExists(atPath: url.path)
        var state = exists ? try PropertyListDecoder().decode(State.self, from: Data(contentsOf: url)) : nil
        let previous = state
        if let draft = state?.draft, !(draft.created..<draft.expires).contains(now) {
          state?.draft = nil
        }
        try update(&state)
        // Drafts are immutable. Reopening the app or the share sheet
        // should not rewrite a photo or refresh its lifetime.
        guard previous?.token != state?.token || previous?.locale != state?.locale ||
              previous?.draft?.id != state?.draft?.id else { return state }
        if let state {
          let encoder = PropertyListEncoder()
          encoder.outputFormat = .binary
          try encoder.encode(state).write(to: url, options: [.atomic, .completeFileProtection])
          var values = URLResourceValues()
          values.isExcludedFromBackup = true
          var location = url
          try location.setResourceValues(values)
        } else if exists {
          try FileManager.default.removeItem(at: url)
        }
        return state
      }
    }
    if let error { throw error }
    guard let outcome else { throw Failure.unavailable }
    return try outcome.get()
  }

  func current(now: Date = Date()) throws -> State? {
    try change(now: now) { _ in }
  }

  func bind(token: UUID?, locale: String, now: Date = Date()) throws -> Draft? {
    try change(now: now) { state in
      if let token {
        state = State(token: token, locale: locale, draft: state?.token == token ? state?.draft : nil)
      } else {
        state = nil
      }
    }?.draft
  }

  func put(_ draft: Draft, token: UUID) throws {
    _ = try change(now: Date()) { state in
      guard state?.token == token else { throw Failure.unavailable }
      guard state?.draft == nil else { throw Failure.occupied }
      state?.draft = draft
    }
  }

  func clear(id: UUID) throws {
    _ = try change(now: Date()) { state in
      if state?.draft?.id == id { state?.draft = nil }
    }
  }
}
