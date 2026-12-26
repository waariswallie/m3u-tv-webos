import 'dart:js_interop';

@JS('m3uTvWebOs')
external _WebOsBridge? get _bridge;

extension type _WebOsBridge._(JSObject _) implements JSObject {
  external void platformBack();
}

final bool isWebOsTv = _bridge != null;

/// Hands Back to the TV, which asks whether to exit the app.
void webOsPlatformBack() => _bridge?.platformBack();
