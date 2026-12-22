import Foundation
import ImageIO
import UniformTypeIdentifiers

// Compile together with PhotoPreparation.swift on macOS, outside the app.
@main
struct PhotoPreparationTests {
  static func main() throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }

    let limit = 3 * 1024 * 1024
    let context = CGContext(data: nil, width: 2400, height: 1800, bitsPerComponent: 8,
                            bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.setFillColor(red: 0.1, green: 0.6, blue: 0.2, alpha: 1)
    context.fill(CGRect(x: 0, y: 0, width: 1200, height: 1800))
    let fixture = context.makeImage()!
    for type in [UTType.heic, .jpeg, .png] {
      let url = folder.appendingPathComponent("source." + type.preferredFilenameExtension!)
      let dest = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil)!
      let info = [kCGImagePropertyOrientation: 6] as CFDictionary
      CGImageDestinationAddImage(dest, fixture, info)
      precondition(CGImageDestinationFinalize(dest))
      let original = try Data(contentsOf: url)
      let result = try PhotoPreparation.encode(url, maxBytes: limit)
      let after = try Data(contentsOf: url)
      precondition(original == after && result.data.count <= limit)
      let source = CGImageSourceCreateWithData(result.data as CFData, nil)!
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil)!
      if type == .png {
        precondition(result.ext == "png")
        precondition([CGImageAlphaInfo.first, .last, .premultipliedFirst, .premultipliedLast].contains(image.alphaInfo))
      } else {
        precondition(image.width == 1536 && image.height == 2048)
      }
      print(type.identifier, image.width, image.height, result.ext, result.data.count)
      do {
        _ = try PhotoPreparation.encode(url, maxBytes: 1)
        preconditionFailure("An impossible byte limit must fail")
      } catch PhotoPreparationError.invalid {}
    }
    let invalid = folder.appendingPathComponent("broken.jpg")
    try Data("invalid".utf8).write(to: invalid)
    do {
      _ = try PhotoPreparation.encode(invalid, maxBytes: limit)
      preconditionFailure("A malformed file must fail")
    } catch PhotoPreparationError.invalid {}
  }
}
