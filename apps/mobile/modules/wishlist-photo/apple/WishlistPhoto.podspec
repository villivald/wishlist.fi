Pod::Spec.new do |s|
  s.name = 'WishlistPhoto'
  s.version = '1.0.0'
  s.summary = 'Prepare a bounded upload from a selected Wishlist photo'
  s.homepage = 'https://wishlist.fi'
  s.license = { :type => 'Proprietary' }
  s.author = 'Wishlist'
  s.source = { :path => '.' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = '*.swift'
  s.dependency 'ExpoModulesCore'
end
