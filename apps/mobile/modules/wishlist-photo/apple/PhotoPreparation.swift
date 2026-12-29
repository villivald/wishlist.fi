import Foundation
import ImageIO
import UniformTypeIdentifiers

enum PhotoPreparationError: Error {
  case invalid
}

enum PhotoPreparation {
  // Read only the metadata, then ask Image I/O for an oriented thumbnail.
  // Never render the full camera frame into a second full-size bitmap.
  static func encode(_ url: URL, maxBytes: Int) throws -> (data: Data, ext: String) {
    try encode(CGImageSourceCreateWithURL(url as CFURL, nil), maxBytes: maxBytes)
  }

  static func encode(_ data: Data, maxBytes: Int) throws -> (data: Data, ext: String) {
    try encode(CGImageSourceCreateWithData(data as CFData, nil), maxBytes: maxBytes)
  }

  private static func encode(_ source: CGImageSource?, maxBytes: Int) throws -> (data: Data, ext: String) {
    guard let source,
          CGImageSourceGetCount(source) == 1,
          let type = CGImageSourceGetType(source) as String?,
          [UTType.jpeg, .png, .webP, .heic, .heif].contains(where: { $0.identifier == type }),
          let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = info[kCGImagePropertyPixelWidth] as? Int,
          let height = info[kCGImagePropertyPixelHeight] as? Int,
          (1...16384).contains(width), (1...16384).contains(height),
          width * height <= 64_000_000 else { throw PhotoPreparationError.invalid }

    var previous = Int.max
    for limit in [2048, 1600, 1200, 960, 768] {
      let side = min(limit, max(width, height))
      if side == previous { continue }
      previous = side
      let result = try autoreleasepool { () throws -> (Data, String) in
        let options: [CFString: Any] = [
          kCGImageSourceCreateThumbnailFromImageAlways: true,
          kCGImageSourceCreateThumbnailWithTransform: true,
          kCGImageSourceThumbnailMaxPixelSize: side,
          kCGImageSourceShouldCacheImmediately: true
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete else {
          throw PhotoPreparationError.invalid
        }
        let alpha = ![CGImageAlphaInfo.none, .noneSkipFirst, .noneSkipLast].contains(image.alphaInfo)
        let bytes = NSMutableData()
        let format = alpha ? UTType.png : UTType.jpeg
        guard let writer = CGImageDestinationCreateWithData(bytes, format.identifier as CFString, 1, nil) else {
          throw PhotoPreparationError.invalid
        }
        let settings: [CFString: Any] = alpha ? [:] : [kCGImageDestinationLossyCompressionQuality: 0.88]
        CGImageDestinationAddImage(writer, image, settings as CFDictionary)
        guard CGImageDestinationFinalize(writer) else { throw PhotoPreparationError.invalid }
        return (bytes as Data, alpha ? "png" : "jpg")
      }
      if result.0.count > 0 && result.0.count <= maxBytes { return result }
    }
    throw PhotoPreparationError.invalid
  }
}
