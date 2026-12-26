/// LG webOS TV, where the web build runs inside the packaged app in `webos/`.
/// `webos/service/bridge.js` defines the `m3uTvWebOs` object read here, so
/// every other browser and every native build gets false and a no-op.
library;

export 'package:m3u_tv/shared/webos_platform_stub.dart'
    if (dart.library.js_interop) 'package:m3u_tv/shared/webos_platform_web.dart';
