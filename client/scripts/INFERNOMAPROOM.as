package {
    import flash.geom.Rectangle;

    public class INFERNOMAPROOM extends BFOUNDATION {

        public static const TYPE:uint = 11;

        public function INFERNOMAPROOM() {
            super();
            _type = TYPE;
            _footprint = [new Rectangle(0, 0, 90, 90)];
            _gridCost = [[new Rectangle(0, 0, 90, 90), 10], [new Rectangle(10, 10, 70, 70), 200]];
            SetProps();
        }

        override public function Setup(building:Object):void {
            // The Inferno Map Room has a single level, even for old saves.
            if (building.l > 1) {
                building.l = 1;
            }
            if (building.prefab > 1) {
                building.prefab = 1;
            }
            super.Setup(building);
            UpdateAvailability();
        }

        override public function Constructed():void {
            super.Constructed();
            UpdateAvailability();
        }

        override public function Tick(seconds:int):void {
            super.Tick(seconds);
            UpdateAvailability();
        }

        public function ViewMap():void {
            UpdateAvailability();
            if (_canFunction) {
                GLOBAL.ShowMap();
            }
            else {
                GLOBAL.Message(KEYS.Get("map_msg_damaged"));
            }
        }

        private function UpdateAvailability():void {
            _canFunction = _lvl.Get() > 0 && _countdownBuild.Get() == 0 &&
                maxHealth > 0 && health >= maxHealth * 0.5;
        }
    }
}
