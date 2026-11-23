require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'ExpoLiveActivity'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = 'MIT'
  s.author         = 'FilmX'
  s.homepage       = 'https://github.com/originmax1/filmx'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/originmax1/filmx.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Shared/ contains symlinks → ios/FilmXLiveActivity/Shared/*.swift so CocoaPods
  # compiles PlaybackAttributes + SharedCommandQueue alongside the module.
  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
