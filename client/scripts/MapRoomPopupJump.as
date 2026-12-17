package {
    import flash.display.MovieClip;
    import flash.geom.Point;
    import flash.text.TextField;

    [Embed(source="/_assets/assets.swf", symbol="MapRoomPopupJump")]
    public dynamic class MapRoomPopupJump extends MovieClip {

        public var mcFrame:frame_CLIP;

        public var tX:TextField;

        public var bJump:Button_CLIP;

        public var tY:TextField;

        public var tMessage:TextField;

        public function MapRoomPopupJump() {
            super();
        }

        public function PrepareCoordinateFields():void {
            tX.text = "";
            tY.text = "";
            tX.maxChars = 0;
            tX.restrict = null;
        }

        public function ReadCoordinates():Point {
            var xText:String = tX.text;
            var yText:String = tY.text;
            var pair:Array = /^\s*(-?\d+)\s*,\s*(-?\d+)\s*$/.exec(xText);
            if (pair && /^\s*$/.test(yText)) {
                return new Point(Number(pair[1]), Number(pair[2]));
            }
            if (!/^\s*-?\d+\s*$/.test(xText) || !/^\s*-?\d+\s*$/.test(yText)) {
                return null;
            }
            return new Point(Number(xText), Number(yText));
        }
    }
}
