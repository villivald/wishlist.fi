# Run against the already open, local Wishlist Dev prototype. Expo owns ios/.
require 'fileutils'
require 'tmpdir'
require 'xcodeproj'

device = ARGV.first
abort 'Pass the booted iPhone simulator UDID.' unless device&.match?(/\A[0-9a-f-]{36}\z/i)
ENV['DEVELOPER_DIR'] ||= '/Applications/Xcode.app/Contents/Developer'
owner = %w[owner owner-create owner-daily].include?(ARGV[1])
bundle = owner ? 'fi.wishlist.mobile.owner.rehearsal' : 'fi.wishlist.mobile.dev'
abort "Install #{bundle} on the simulator first." unless system(
  'xcrun', 'simctl', 'get_app_container', device, bundle, 'app', out: File::NULL
)

# A disposable host lets XCTest drive the running app without regenerating the native project.
Dir.mktmpdir('wishlist-review') do |dir|
  Dir.chdir(dir) do
    session_test = { 'fresh-preferences' => 'testFreshPreferences', 'home' => 'testHome', 'tab-motion' => 'testTabMotion', 'tab-photos' => 'testTabPhotos', 'account-transitions' => 'testAccountTransitions', 'navigation' => 'testNavigation', 'sessions' => 'testSessions', 'reads' => 'testReads', 'writes' => 'testWrites',
                     'password-setup' => 'testPasswordSetup', 'password' => 'testPassword', 'account' => 'testAccountReview', 'identities' => 'testIdentities', 'preferences' => 'testPreferences', 'profile' => 'testProfileChanges', 'avatar' => 'testProfilePhoto', 'timing' => 'testSearchTiming', 'categories' => 'testCategories', 'reports' => 'testReports', 'blocks' => 'testBlocks', 'posting' => 'testPosting', 'leave' => 'testLeaveList', 'list-settings' => 'testListSettings', 'list-management' => 'testListManagement', 'deletion' => 'testDeletion', 'groups' => 'testGroups', 'guests' => 'testGuests', 'sharing' => 'testSharing', 'favorites' => 'testFavorites', 'wish-management' => 'testWishManagement', 'category-switches' => 'testCategorySwitches', 'search' => 'testSearch', 'discovery' => 'testDiscovery', 'verification' => 'testVerificationEntry', 'links' => 'testSharedLinks', 'cross-device' => 'testCrossDevice', 'owner' => 'testOwnerRead',
                     'owner-create' => 'testOwnerCreate', 'owner-daily' => 'testOwnerDaily' }[ARGV[1]]
    selection = session_test ? ["-only-testing:ReviewTests/Sessions/#{session_test}"] : []
    source = session_test ? 'SessionTests.swift' : 'ReviewTests.swift'
    FileUtils.cp(File.join(__dir__, source), 'ReviewTests.swift')
    if %w[cross-device links verification discovery categories category-switches reports blocks posting leave list-settings list-management wish-management deletion groups guests sharing favorites search profile avatar preferences account identities password password-setup owner-create owner-daily].include?(ARGV[1])
      check = ENV.fetch('WISHLIST_CHECK_URL')
      abort 'Expected a loopback test runner' unless check.match?(%r{\Ahttp://127\.0\.0\.1:\d{1,5}/[a-f0-9-]{36}\z})
      source = File.read(File.join(__dir__, 'CrossDevice.swift'))
      File.open('ReviewTests.swift', 'a') { |file| file.puts(source.gsub('CHECK_URL', check)) }
    end
    sharing = ARGV[1] == 'owner-daily' && ENV['WISHLIST_CHECK_SHARING'] == '1'
    if sharing
      FileUtils.cp(File.join(__dir__, 'ShareHost.swift'), 'DemoHost.swift')
    else
      File.write('DemoHost.swift', "import UIKit\n@main class Host: UIResponder, UIApplicationDelegate {}\n")
    end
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
        config.build_settings['INFOPLIST_KEY_UIApplicationSceneManifest_Generation'] = 'YES' if target == host && sharing
        config.build_settings['TEST_TARGET_NAME'] = host.name if target == tests
        config.build_settings['SWIFT_ACTIVE_COMPILATION_CONDITIONS'] = 'OWNER_REHEARSAL' if target == tests && owner
        config.build_settings['SWIFT_ACTIVE_COMPILATION_CONDITIONS'] = 'OWNER_REHEARSAL CHECK_SHARING' if target == tests && sharing
        if target == tests && ARGV[1] == 'wish-management' && ENV['WISHLIST_LARGE_PHOTO'] == '1'
          config.build_settings['SWIFT_ACTIVE_COMPILATION_CONDITIONS'] = 'LARGE_PHOTO'
        end
        if target == tests && ARGV[1] == 'cross-device' && ENV['WISHLIST_SIMULATOR_CHECK'] == 'interrupt'
          config.build_settings['SWIFT_ACTIVE_COMPILATION_CONDITIONS'] = 'INTERRUPT_RESERVATION'
        end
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
                    '-parallel-testing-enabled', 'NO', '-derivedDataPath', 'Build', *selection, 'test')
    if (passed || sharing) && %w[home verification discovery categories search timing profile avatar preferences account identities password password-setup navigation writes wish-management deletion groups guests sharing favorites list-management list-settings owner-daily].include?(ARGV[1]) && ENV['WISHLIST_NAVIGATION_SHOTS'] == '1'
      result = Dir['Build/Logs/Test/*.xcresult'].first
      stage = %w[home verification discovery categories search timing].include?(ARGV[1]) ? 'step-7-2' : 'step-7-1'
      stage = 'step-7-3' if %w[profile avatar preferences account identities password password-setup].include?(ARGV[1])
      stage = 'step-7-5' if %w[list-management list-settings].include?(ARGV[1])
      stage = 'step-7-11' if ARGV[1] == 'deletion'
      stage = 'step-7-10' if ARGV[1] == 'groups'
      stage = 'step-7-9' if ARGV[1] == 'guests'
      stage = 'step-7-8' if ARGV[1] == 'sharing'
      stage = 'step-7-7' if ARGV[1] == 'favorites'
      stage = 'step-7-6' if ARGV[1] == 'wish-management'
      stage = 'step-7-13' if ARGV[1] == 'owner-daily'
      folder = File.expand_path("../../../.local/mobile/#{stage}/#{Time.now.strftime('%Y%m%d-%H%M%S')}", __dir__)
      FileUtils.mkdir_p(folder)
      abort 'Could not export simulator screenshots.' unless result && system(
        'xcrun', 'xcresulttool', 'export', 'attachments', '--path', result, '--output-path', folder
      )
      puts "Local navigation screenshots: #{folder}"
    end
    exit(passed ? 0 : 1)
  end
end
