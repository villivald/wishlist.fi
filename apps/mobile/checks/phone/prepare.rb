require 'fileutils'
require 'ipaddr'
require 'openssl'
require 'securerandom'
require 'xcodeproj'

# Generate a second local workspace alongside Expo's untouched project.
File.umask(0077)
root = File.expand_path('../../../..', __dir__)
private_dir = File.join(root, '.local/mobile/phone-sessions')
host = IPAddr.new(ARGV.fetch(0))
abort 'Supply the Mac’s private Wi-Fi IPv4 address.' unless host.ipv4? && host.private?
name = ARGV.fetch(1, host.to_s)
named = name != host.to_s
if named
  abort 'Invalid local hostname.' unless name.match?(/\A[a-z0-9][a-z0-9-]{0,62}\.local\z/)
  private_dir = File.join(private_dir, 'named')
end
FileUtils.mkdir_p(private_dir)
Dir.chdir(private_dir) do
  unless File.exist?('cert.pem')
    system('openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '7',
           '-keyout', 'key.pem', '-out', 'cert.pem', '-subj', "/CN=#{name}",
           '-addext', "subjectAltName=#{named ? 'DNS' : 'IP'}:#{name}", '-addext', 'extendedKeyUsage=serverAuth',
           '-addext', 'basicConstraints=critical,CA:FALSE', exception: true)
    File.write('pairing', SecureRandom.hex(32))
    File.write('host', host.to_s)
    File.write('hostname', name) if named
  end
  abort 'Mac name changed. Rebuild with new credentials.' if named && File.read('hostname') != name
  abort 'Address changed. Prepare new credentials and rebuild.' unless File.read('host') == host.to_s
end
cert = OpenSSL::X509::Certificate.new(File.read(File.join(private_dir, 'cert.pem')))
abort 'Renew the local certificate.' unless cert.not_after > Time.now
Dir.chdir(File.join(root, 'apps/mobile/ios')) do
  FileUtils.mkdir_p('Sessions')
  FileUtils.mkdir_p('WishlistSessions.xcodeproj/xcshareddata/xcschemes')
  FileUtils.mkdir_p('WishlistSessions.xcworkspace')
  %w[
    xcworkspace/contents.xcworkspacedata
    xcodeproj/xcshareddata/xcschemes/WishlistDev.xcscheme
  ].each do |suffix|
    source = "WishlistDev.#{suffix}"
    contents = File.read(source).gsub('WishlistDev.xcodeproj', 'WishlistSessions.xcodeproj')
    File.write(source.gsub('WishlistDev', 'WishlistSessions'), contents)
  end
  plist = Xcodeproj::Plist.read_from_path('WishlistDev/Info.plist')
  plist.delete('CFBundleURLTypes')
  client = ENV.fetch('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID', '')
  unless client.empty?
    abort 'Invalid Google iOS client ID.' unless client.match?(/\A[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com\z/)
    scheme = client.split('.').reverse.join('.')
    plist['CFBundleURLTypes'] = [{ 'CFBundleURLSchemes' => [scheme] }]
  end
  plist.delete('NSBonjourServices')
  plist['CFBundleDisplayName'] = 'Wishlist Sessions'
  plist['NSLocalNetworkUsageDescription'] = 'Wishlist Sessions connects to the private test server on your Mac.'
  plist['SessionsHost'] = name
  plist['SessionsPairing'] = File.read(File.join(private_dir, 'pairing'))
  plist['SessionsCertificate'] = [cert.to_der].pack('m0')
  Xcodeproj::Plist.write_to_path(plist, 'Sessions/Info.plist')
  entitlements = {}
  if ENV['WISHLIST_TEST_CAPABILITIES'] == '1'
    abort 'Use the named local server for Associated Domains.' unless named
    entitlements['com.apple.developer.applesignin'] = ['Default']
    entitlements['com.apple.developer.associated-domains'] = ["applinks:#{ENV.fetch('EXPO_PUBLIC_TEST_LINKS')}"]
  end
  Xcodeproj::Plist.write_to_path(entitlements, 'Sessions/Sessions.entitlements')
  File.write('Sessions/Bridge.h', "#import <react-native-webview/RNCWebViewImpl.h>\n")
  delegate = File.read('WishlistDev/AppDelegate.swift')
  entry = 'let delegate = ReactNativeDelegate()'
  abort 'Expo app delegate changed.' unless delegate.include?(entry)
  File.write('Sessions/AppDelegate.swift', delegate.sub(entry, "LocalAPI.install()\n    #{entry}"))
  FileUtils.cp('WishlistDev.xcodeproj/project.pbxproj', 'WishlistSessions.xcodeproj/project.pbxproj')
  project = Xcodeproj::Project.open('WishlistSessions.xcodeproj')
  app = project.targets.find { |target| target.name == 'WishlistDev' }
  abort 'Wishlist Dev target missing.' unless app
  app.build_configurations.each do |config|
    config.build_settings.merge!('PRODUCT_BUNDLE_IDENTIFIER' => 'fi.wishlist.mobile.sessions',
                                 'INFOPLIST_FILE' => 'Sessions/Info.plist',
                                 'CODE_SIGN_ENTITLEMENTS' => 'Sessions/Sessions.entitlements',
                                 'SWIFT_OBJC_BRIDGING_HEADER' => 'Sessions/Bridge.h')
  end
  delegate_ref = project.files.find { |file| file.path == 'WishlistDev/AppDelegate.swift' }
  delegate_ref.path = 'Sessions/AppDelegate.swift'
  app.add_file_references([project.main_group.new_file('../checks/phone/LocalAPI.swift')])
  if ENV['WISHLIST_SHARE_EXTENSION'] == '1'
    require_relative '../../share/target'
    add_share_target(project, app, 'Sessions')
  end
  project.save
end
