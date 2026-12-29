# Generate from the app's build identity. Never copy the app's network,
# associated domain, Keychain or login settings to the share extension.
def add_share_target(project, app, directory)
  bundle = app.build_configurations.first.build_settings.fetch('PRODUCT_BUNDLE_IDENTIFIER')
  group = "group.#{bundle}.share"
  entitlement = { 'com.apple.security.application-groups' => [group] }
  host_path = "#{directory}/Info.plist"
  host = Xcodeproj::Plist.read_from_path(host_path)
  host['WishlistShareGroup'] = group
  Xcodeproj::Plist.write_to_path(host, host_path)
  path = "#{directory}/#{directory}.entitlements"
  Xcodeproj::Plist.write_to_path(Xcodeproj::Plist.read_from_path(path).merge(entitlement), path)
  Xcodeproj::Plist.write_to_path(entitlement, "#{directory}/Share.entitlements")
  info = host.slice('CFBundleShortVersionString', 'CFBundleVersion', 'WishlistShareGroup').merge(
    'CFBundleName' => '$(PRODUCT_NAME)', 'CFBundleDisplayName' => host.fetch('CFBundleDisplayName'),
    'CFBundlePackageType' => 'XPC!', 'CFBundleExecutable' => '$(EXECUTABLE_NAME)',
    'CFBundleIdentifier' => '$(PRODUCT_BUNDLE_IDENTIFIER)',
    'NSExtension' => {
      'NSExtensionPointIdentifier' => 'com.apple.share-services',
      'NSExtensionPrincipalClass' => '$(PRODUCT_MODULE_NAME).ShareViewController',
      'NSExtensionAttributes' => { 'NSExtensionActivationRule' => {
        'NSExtensionActivationSupportsWebURLWithMaxCount' => 1,
        'NSExtensionActivationSupportsImageWithMaxCount' => 1
      } }
    }
  )
  Xcodeproj::Plist.write_to_path(info, "#{directory}/Share.plist")
  target = project.new_target(:app_extension, 'WishlistShare', :ios, '16.4')
  target.build_configurations.each do |config|
    config.build_settings.merge!(
      'PRODUCT_NAME' => 'WishlistShare',
      'PRODUCT_BUNDLE_IDENTIFIER' => "#{bundle}.share",
      'INFOPLIST_FILE' => "#{directory}/Share.plist",
      'CODE_SIGN_ENTITLEMENTS' => "#{directory}/Share.entitlements",
      'SWIFT_VERSION' => '5.0', 'TARGETED_DEVICE_FAMILY' => '1',
      'APPLICATION_EXTENSION_API_ONLY' => 'YES', 'SKIP_INSTALL' => 'YES'
    )
  end
  files = %w[../share/ShareViewController.swift ../modules/wishlist-photo/apple/ShareInbox.swift
             ../modules/wishlist-photo/apple/PhotoPreparation.swift]
  target.add_file_references(files.map { |file| project.main_group.new_file(file) })
  app.add_dependency(target)
  phase = app.new_copy_files_build_phase('Embed App Extensions')
  phase.dst_subfolder_spec = '13'
  phase.add_file_reference(target.product_reference).settings = { 'ATTRIBUTES' => %w[RemoveHeadersOnCopy] }
  # Embed before the React Native and Pods scripts to avoid a build cycle.
  app.build_phases.move(phase, 1)
end
