// ObjC bridge for the WidgetStore Swift module. RN's bridge still discovers
// modules via the ObjC runtime, so even Swift modules need this stub file
// unless we switch the app to the New Architecture (currently off per
// app.json "newArchEnabled": false).
//
// Method signatures must match @objc(...) names in WidgetStore.swift.

#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(WidgetStore, NSObject)

RCT_EXTERN_METHOD(setLastWatched:(NSDictionary *)payload
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setMyListTop:(NSDictionary *)payload
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(removeFromMyList:(NSString *)dramaId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(clearMyList:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(clearAll:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

@end
