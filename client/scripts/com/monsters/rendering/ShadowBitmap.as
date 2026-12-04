package com.monsters.rendering {
    import flash.display.BitmapData;
    import flash.geom.Rectangle;
    import flash.utils.Dictionary;

    public class ShadowBitmap {
        private static const converted:Dictionary = new Dictionary(true);

        public static function forNormalBlend(source:BitmapData):BitmapData {
            if (source in converted) {
                return converted[source] === true ? source : converted[source] as BitmapData;
            }
            var bounds:Rectangle = source.rect;
            var pixels:Vector.<uint> = source.getVector(bounds);
            var needsConversion:Boolean = false;
            for (var index:int = 0; index < pixels.length; ++index) {
                var pixel:uint = pixels[index];
                var alpha:uint = pixel >>> 24;
                if (alpha == 0) {
                    continue;
                }
                var gray:uint = pixel & 0xff;
                if (gray != ((pixel >>> 8) & 0xff) || gray != ((pixel >>> 16) & 0xff)) {
                    // A tinted shadow needs the original channel-by-channel multiplication.
                    converted[source] = null;
                    return null;
                }
                if (gray != 0) {
                    needsConversion = true;
                    // Black source-over attenuates the opaque ground by the same factor as gray multiply.
                    pixels[index] = uint(Math.round(alpha * (255 - gray) / 255)) << 24;
                }
            }
            if (!needsConversion) {
                converted[source] = true;
                return source;
            }
            var result:BitmapData = new BitmapData(bounds.width, bounds.height, true, 0);
            result.setVector(bounds, pixels);
            converted[source] = result;
            return result;
        }
    }
}
