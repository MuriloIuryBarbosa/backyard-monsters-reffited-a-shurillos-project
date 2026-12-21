package {
    import flash.geom.Rectangle;

    public class INFERNOMAPROOM extends BFOUNDATION {
        public function INFERNOMAPROOM() {
            super();
            _type = 11;
            _footprint = [new Rectangle(0, 0, 90, 90)];
            _gridCost = [[new Rectangle(0, 0, 90, 90), 10], [new Rectangle(10, 10, 70, 70), 200]];
            SetProps();
        }

        override public function Tick(elapsed:int):void {
            super.Tick(elapsed);
            _canFunction = _countdownBuild.Get() <= 0 && health >= maxHealth * 0.5;
        }

        override public function PlaceB():void {
            super.PlaceB();
            GLOBAL._bMap = this;
        }

        override public function Constructed():void {
            super.Constructed();
            GLOBAL._bMap = this;
        }

        override public function Setup(data:Object):void {
            super.Setup(data);
            GLOBAL._bMap = this;
        }

        override public function RecycleC():void {
            if (GLOBAL._bMap == this) GLOBAL._bMap = null;
            super.RecycleC();
        }

        public static function get canOpenMap2():Boolean {
            var room:INFERNOMAPROOM = GLOBAL._bMap as INFERNOMAPROOM;
            return BASE.isMainYardInfernoOnly && GLOBAL.mode == GLOBAL.e_BASE_MODE.BUILD && Boolean(GLOBAL._flags.infernoMap2)
                && room != null && room._lvl.Get() >= 2 && room._countdownBuild.Get() == 0 && room._countdownUpgrade.Get() == 0
                && room.health >= room.maxHealth * 0.5 && GLOBAL.townHall != null && GLOBAL.townHall._lvl.Get() >= 6;
        }
    }
}
