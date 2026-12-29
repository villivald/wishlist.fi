import Foundation

@main
struct ShareInboxTests {
  static func main() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: directory) }
    let app = ShareInbox(directory: directory)
    let share = ShareInbox(directory: directory)
    let token = UUID(), replacement = UUID()
    let url = URL(string: "https://example.org/cups?size=m#blue")!
    let link = try ShareInbox.Draft(title: "  Blue cup  ", link: url)
    let bytes = Data([1, 2, 3])
    let photo = try ShareInbox.Draft(photo: (bytes, "jpg"))
    func rejected(_ reason: ShareInbox.Failure, _ action: () throws -> Void) throws {
      do { try action(); fatalError("Unexpected success") }
      catch let failure as ShareInbox.Failure { precondition(reason == failure) }
    }
    try rejected(.invalid) { _ = try ShareInbox.Draft() }
    try rejected(.invalid) { _ = try ShareInbox.Draft(link: url, photo: (bytes, "png")) }
    try rejected(.invalid) { _ = try ShareInbox.Draft(photo: (Data(count: 3145729), "png")) }
    for value in ["file:///tmp/file", "data:text/plain,abc", "https://a:b@example.org", "mailto:a@example.org"] {
      try rejected(.invalid) { _ = try ShareInbox.Draft(link: URL(string: value)) }
    }
    try rejected(.unavailable) { try share.put(link, token: token) }
    _ = try app.bind(token: token, locale: "fi")
    let bound = try share.current()
    precondition(bound?.locale == "fi" && bound?.token == token)
    try share.put(link, token: token)
    try rejected(.occupied) { try share.put(photo, token: token) }
    let idea = try app.bind(token: token, locale: "en")
    precondition(idea?.link == url.absoluteString && idea?.title == "Blue cup")
    try app.clear(id: link.id)
    try share.put(photo, token: token)
    try app.clear(id: link.id)
    let current = try app.current()
    precondition(current?.draft?.photo == bytes)
    let expired = try app.current(now: photo.created.addingTimeInterval(86400))
    precondition(expired?.draft == nil)
    try share.put(link, token: token)
    let switched = try app.bind(token: replacement, locale: "fi")
    precondition(switched == nil)
    try rejected(.unavailable) { try share.put(link, token: token) }
    try share.put(photo, token: replacement)
    _ = try app.bind(token: nil, locale: "")
    let cleared = try share.current()
    precondition(cleared == nil)
    try rejected(.unavailable) { try share.put(photo, token: replacement) }
    print("Share inbox checks passed")
  }
}
