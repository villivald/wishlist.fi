# A pod install after a phone build can keep Release binaries and lose their
# configuration markers. Restore only markers whose local archive matches
# byte-for-byte, then let Xcode's normal build phases switch configurations.
require 'digest'
require 'open3'

Dir.chdir(File.expand_path('../ios/Pods', __dir__)) do
  def align(directory, archive, member, installed, marker, lowercase: false)
    binary = File.join(directory, installed)
    return unless File.file?(binary)
    config = %w[Debug Release].find do |name|
      files = Dir[archive.sub('CONFIG', name.downcase)]
      next unless files.length == 1
      digest = Digest::SHA256.new
      result = Open3.popen2('tar', '-xOf', files.first, member) do |stdin, stdout, wait|
        stdin.close
        while (chunk = stdout.read(128 * 1024))
          digest.update(chunk)
        end
        wait.value.success?
      end
      result && digest == Digest::SHA256.file(binary)
    end
    abort "No matching cached binary for #{directory}. Check the Pods installation." unless config
    config = config.downcase if lowercase
    path = File.join(directory, marker)
    return if File.exist?(path) && File.read(path).strip == config
    File.write(path, config)
    puts "Restored #{directory} marker (#{config})"
  end

  slice = 'ios-arm64_x86_64-simulator'
  marker = '.last_build_configuration'
  react = "React.xcframework/#{slice}/React.framework/React"
  align('React-Core-prebuilt', 'ReactNativeCore-artifacts/reactnative-core-*-CONFIG.tar.gz', react, react, marker)
  deps = "ReactNativeDependencies.xcframework/#{slice}/ReactNativeDependencies.framework/ReactNativeDependencies"
  align('ReactNativeDependencies', 'ReactNativeDependencies-artifacts/reactnative-dependencies-*-CONFIG.tar.gz',
        "packages/react-native/third-party/#{deps}", "framework/packages/react-native/#{deps}", marker)
  hermes = "destroot/Library/Frameworks/universal/hermesvm.xcframework/#{slice}/hermesvm.framework/hermesvm"
  align('hermes-engine', 'hermes-engine-artifacts/hermes-ios-*-CONFIG.tar.gz', "./#{hermes}", hermes, marker)
  Dir['Expo*/artifacts'].each do |artifacts|
    name = File.dirname(artifacts)
    file = "#{name}.xcframework/#{slice}/#{name}.framework/#{name}"
    align(name, "#{artifacts}/#{name}-CONFIG.tar.gz", file, file, "artifacts/#{marker}", lowercase: true)
  end
end
