import ExpoModulesCore
import Foundation

public final class WishlistPhotoModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WishlistPhoto")

    AsyncFunction("sharedDraft") { (account: String?, locale: String) -> [String: String]? in
      guard let inbox = ShareInbox() else { return nil }
      return try self.sharedDraft(inbox, account: account, locale: locale)
    }
    AsyncFunction("discardSharedDraft") { (value: String) in
      guard let inbox = ShareInbox(), let id = UUID(uuidString: value) else { return }
      try inbox.clear(id: id)
      for ext in ["jpg", "png"] {
        try? FileManager.default.removeItem(at: self.preview(id, ext))
      }
    }

    AsyncFunction("prepare") { (url: URL, maxBytes: Int) -> String in
      let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      let source = url.resolvingSymlinksInPath()
      guard url.isFileURL, source.path.hasPrefix(cache.resolvingSymlinksInPath().path + "/") else {
        throw PhotoPreparationError.invalid
      }
      let result = try PhotoPreparation.encode(source, maxBytes: maxBytes)
      let output = cache.appendingPathComponent(UUID().uuidString).appendingPathExtension(result.ext)
      try result.data.write(to: output, options: .atomic)
      return output.absoluteString
    }
  }

  private func preview(_ id: UUID, _ ext: String) -> URL {
    let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    return cache.appendingPathComponent("SharedWish").appendingPathComponent(id.uuidString)
      .appendingPathExtension(ext)
  }

  private func sharedDraft(_ inbox: ShareInbox, account: String?, locale: String) throws -> [String: String]? {
    let key = "wishlist.share.binding"
    let settings = UserDefaults.standard
    let binding = settings.dictionary(forKey: key) as? [String: String]
    var token: UUID?
    if let account {
      let previous = binding?["account"] == account ? binding?["token"].flatMap(UUID.init(uuidString:)) : nil
      let value = previous ?? UUID()
      settings.set(["account": account, "token": value.uuidString], forKey: key)
      token = value
    } else {
      settings.removeObject(forKey: key)
    }
    let draft = try inbox.bind(token: token, locale: locale)
    let cache = preview(UUID(), "jpg").deletingLastPathComponent()
    let fm = FileManager.default
    if fm.fileExists(atPath: cache.path) {
      for url in try fm.contentsOfDirectory(at: cache, includingPropertiesForKeys: nil)
        where url.deletingPathExtension().lastPathComponent != draft?.id.uuidString {
        try fm.removeItem(at: url)
      }
    }
    guard let draft else { return nil }
    var result = ["id": draft.id.uuidString, "title": draft.title]
    result["link"] = draft.link
    result["host"] = draft.link.flatMap { URL(string: $0)?.host }
    result["expires"] = String(draft.expires.timeIntervalSince1970 * 1000)
    if let photo = draft.photo, let ext = draft.ext {
      try fm.createDirectory(at: cache, withIntermediateDirectories: true)
      let file = preview(draft.id, ext)
      if !fm.fileExists(atPath: file.path) {
        try photo.write(to: file, options: [.atomic, .completeFileProtection])
      }
      result["uri"] = file.absoluteString
    }
    return result
  }
}
