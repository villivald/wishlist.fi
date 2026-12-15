# Run against the already open, local Wishlist Dev prototype. Expo owns ios/.
require 'fileutils'
require 'tmpdir'
require 'xcodeproj'

device = ARGV.first
abort 'Pass the booted iPhone simulator UDID.' unless device&.match?(/\A[0-9a-f-]{36}\z/i)
ENV['DEVELOPER_DIR'] ||= '/Applications/Xcode.app/Contents/Developer'
abort 'Open Wishlist Dev on the simulator first.' unless system(
  'xcrun', 'simctl', 'get_app_container', device, 'fi.wishlist.mobile.dev', 'app', out: File::NULL
)

# A disposable host lets XCTest drive the running app without regenerating the native project.
Dir.mktmpdir('wishlist-review') do |dir|
  Dir.chdir(dir) do
    FileUtils.cp(File.join(__dir__, 'ReviewTests.swift'), '.')
    File.write('DemoHost.swift', "import UIKit\n@main class Host: UIResponder, UIApplicationDelegate {}\n")
    project = Xcodeproj::Project.new('Review.xcodeproj')
    host = project.new_target(:application, 'DemoHost', :ios, '17.0')
    tests = project.new_target(:ui_test_bundle, 'ReviewTests', :ios, '17.0')
    [host, tests].each do |target|
      target.build_configurations.each do |config|
        config.build_settings.merge!(
          'PRODUCT_BUNDLE_IDENTIFIER' => "fi.wishlist.local.#{target.name}",
          'GENERATE_INFOPLIST_FILE' => 'YES',
          'SWIFT_VERSION' => '5.0',
          'TARGETED_DEVICE_FAMILY' => '1'
        )
        config.build_settings['TEST_TARGET_NAME'] = host.name if target == tests
      end
      target.add_file_references([project.main_group.new_file("#{target.name}.swift")])
    end
    tests.add_dependency(host)
    project.save
    scheme = Xcodeproj::XCScheme.new
    scheme.configure_with_targets(host, tests)
    scheme.save_as(project.path, 'Review', true)
    passed = system('xcodebuild', '-project', project.path.to_s, '-scheme', 'Review',
                    '-destination', "platform=iOS Simulator,id=#{device}",
                    '-parallel-testing-enabled', 'NO', '-derivedDataPath', 'Build', 'test')
    exit(passed ? 0 : 1)
  end
end
