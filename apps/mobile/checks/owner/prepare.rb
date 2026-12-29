require 'fileutils'
require 'xcodeproj'

# Copy only the Expo workspace metadata. Reuse its original app delegate
# and Pods, without the Sessions network bridge or local server trust.
File.umask(0077)
mode = ARGV.fetch(0)
abort 'Unknown owner build.' unless %w[simulator simulator-create simulator-daily device device-create device-daily].include?(mode)
simulator = mode.start_with?('simulator')
Dir.chdir(File.expand_path('../../ios', __dir__)) do
  FileUtils.mkdir_p('Owner')
  FileUtils.mkdir_p('WishlistOwner.xcodeproj/xcshareddata/xcschemes')
  FileUtils.mkdir_p('WishlistOwner.xcworkspace')
  %w[
    xcworkspace/contents.xcworkspacedata
    xcodeproj/xcshareddata/xcschemes/WishlistDev.xcscheme
  ].each do |suffix|
    source = "WishlistDev.#{suffix}"
    contents = File.read(source).gsub('WishlistDev.xcodeproj', 'WishlistOwner.xcodeproj')
    File.write(source.gsub('WishlistDev', 'WishlistOwner'), contents)
  end
  plist = Xcodeproj::Plist.read_from_path('WishlistDev/Info.plist')
  %w[CFBundleURLTypes NSBonjourServices NSLocalNetworkUsageDescription NSUserActivityTypes RCTMetroPort NSAppTransportSecurity].each do |key|
    plist.delete(key)
  end
  plist['CFBundleDisplayName'] = simulator ? 'Owner Rehearsal' : 'Wishlist Owner'
  Xcodeproj::Plist.write_to_path(plist, 'Owner/Info.plist')
  Xcodeproj::Plist.write_to_path({}, 'Owner/Owner.entitlements')
  FileUtils.cp('WishlistDev.xcodeproj/project.pbxproj', 'WishlistOwner.xcodeproj/project.pbxproj')
  project = Xcodeproj::Project.open('WishlistOwner.xcodeproj')
  app = project.targets.find { |target| target.name == 'WishlistDev' }
  abort 'Missing native target.' unless app
  app.build_configurations.each do |config|
    config.build_settings.merge!(
      'PRODUCT_BUNDLE_IDENTIFIER' => simulator ? 'fi.wishlist.mobile.owner.rehearsal' : 'fi.wishlist.mobile.owner',
      'INFOPLIST_FILE' => 'Owner/Info.plist',
      'CODE_SIGN_ENTITLEMENTS' => 'Owner/Owner.entitlements',
      'ENTRY_FILE' => "$(SRCROOT)/../checks/owner/#{mode}.ts"
    )
  end
  if mode == 'simulator-daily' || (mode == 'device-daily' && ENV['WISHLIST_SHARE_EXTENSION'] == '1')
    require_relative '../../share/target'
    add_share_target(project, app, 'Owner')
  end
  project.save
end
