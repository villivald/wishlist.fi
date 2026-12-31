import SwiftUI

// Only compiled into the disposable Simulator host. Pass a local image
// or a non-resolving URL through the real system share sheet.
@main
struct Host: App {
  @State private var presenting = false

  var body: some Scene {
    WindowGroup {
      Button("Share test item") { presenting = true }
        .sheet(isPresented: $presenting) { TestShareSheet() }
    }
  }
}

struct TestShareSheet: UIViewControllerRepresentable {
  func makeUIViewController(context: Context) -> UIActivityViewController {
    let item: Any
    if ProcessInfo.processInfo.arguments.contains("photo") {
      item = UIGraphicsImageRenderer(size: CGSize(width: 360, height: 240)).image { canvas in
        UIColor.systemYellow.setFill()
        canvas.fill(CGRect(x: 0, y: 0, width: 360, height: 240))
      }
    } else {
      item = URL(string: "https://www.shop.invalid/blue-cup?size=m")!
    }
    return UIActivityViewController(activityItems: [item], applicationActivities: nil)
  }

  func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}

}
