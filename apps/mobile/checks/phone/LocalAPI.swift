internal import Expo
import Foundation
import Security

// Compiled only in the separate local Wishlist Sessions target. Keep this
// certificate and the pairing header out of Expo's ordinary app and Metro.
final class LocalAPI: URLProtocol, URLSessionTaskDelegate, @unchecked Sendable {
  private static let host = Bundle.main.object(forInfoDictionaryKey: "SessionsHost") as! String
  private static let pairing =
    Bundle.main.object(forInfoDictionaryKey: "SessionsPairing") as! String
  private static let certificate = SecCertificateCreateWithData(
    nil,
    Data(base64Encoded: Bundle.main.object(forInfoDictionaryKey: "SessionsCertificate") as! String)!
      as CFData)!
  private var session: URLSession?

  @MainActor static func install() {
    precondition(Bundle.main.bundleIdentifier == "fi.wishlist.mobile.sessions")
    RNCWebViewImpl.setCustomCertificatesForHost([host: certificate])
    ExpoFetchCustomExtension.setCustomURLSessionConfigurationProvider {
      let configuration = URLSessionConfiguration.ephemeral
      configuration.protocolClasses = [LocalAPI.self]
      return configuration
    }
  }

  override class func canInit(with request: URLRequest) -> Bool {
    guard let url = request.url else { return false }
    return url.scheme == "https" && url.host == host && url.port == 3019
      && url.path.hasPrefix("/api/v1/")
  }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpShouldSetCookies = false
    configuration.urlCache = nil
    let session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    self.session = session
    var outgoing = request
    outgoing.timeoutInterval = 18
    outgoing.setValue(Self.pairing, forHTTPHeaderField: "X-Wishlist-Test")
    session.dataTask(with: outgoing) { [weak self] data, response, error in
      guard let self else { return }
      if let error {
        client?.urlProtocol(self, didFailWithError: error)
      } else if let response {
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        if let data { client?.urlProtocol(self, didLoad: data) }
        client?.urlProtocolDidFinishLoading(self)
      } else {
        client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))
      }
    }.resume()
    session.finishTasksAndInvalidate()
  }
  override func stopLoading() {
    session?.invalidateAndCancel()
  }
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
  func urlSession(
    _ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    let space = challenge.protectionSpace
    guard space.authenticationMethod == NSURLAuthenticationMethodServerTrust,
      space.host == Self.host, space.port == 3019, let trust = space.serverTrust,
      SecTrustSetAnchorCertificates(trust, [Self.certificate] as CFArray) == errSecSuccess,
      SecTrustSetAnchorCertificatesOnly(trust, true) == errSecSuccess,
      SecTrustEvaluateWithError(trust, nil),
      let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate],
      let leaf = chain.first, CFEqual(leaf, Self.certificate)
    else {
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }
    completionHandler(.useCredential, URLCredential(trust: trust))
  }
}
