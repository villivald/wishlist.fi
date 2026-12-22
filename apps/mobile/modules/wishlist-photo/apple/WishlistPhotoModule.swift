import ExpoModulesCore
import Foundation

public final class WishlistPhotoModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WishlistPhoto")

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
}
