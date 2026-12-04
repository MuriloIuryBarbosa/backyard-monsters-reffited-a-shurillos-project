package com.monsters.subscriptions {
    import com.monsters.interfaces.IHandler;
    import com.monsters.rewarding.Reward;
    import com.monsters.rewarding.RewardHandler;
    import com.monsters.subscriptions.rewards.DAVEStatueReward;
    import com.monsters.subscriptions.rewards.ExtraTilesReward;
    import com.monsters.subscriptions.rewards.GoldenDAVEReward;
    import com.monsters.subscriptions.rewards.ImprovedHCCReward;
    import com.monsters.subscriptions.rewards.YardPlannerExtraSlotsReward;
    import com.monsters.subscriptions.ui.SubscriptionResourceIcon;
    import com.monsters.subscriptions.ui.controlPanel.SubscriptionControlPanelPopup;
    import flash.events.Event;
    import flash.events.MouseEvent;

    public class SubscriptionHandler implements IHandler {

        public static const JOIN:String = "startSubscription";

        public static const CANCEL:String = "cancelSubscription";

        public static const CANCELCONFIRM:String = "cancelConfirmation";

        public static const CLOSECONFIRM:String = "closeConfirmation";

        public static const CHANGE:String = "changeSubscription";

        public static const REACTIVATE:String = "reactiveSubscription";

        private static var _instance:SubscriptionHandler;

        public static var ignoreAB:Boolean = false;

        private var _rewardIDs:Vector.<String>;

        private var _renewalDate:uint;

        private var _expirationDate:uint;

        private var _icon:SubscriptionResourceIcon;

        private var _service:SubscriptionService;

        public function SubscriptionHandler() {
            this._rewardIDs = Vector.<String>([ImprovedHCCReward.ID, DAVEStatueReward.ID, GoldenDAVEReward.ID, ExtraTilesReward.ID, YardPlannerExtraSlotsReward.ID]);
            super();
        }

        public static function get instance():SubscriptionHandler {
            if (!_instance) {
                _instance = new SubscriptionHandler();
                _instance._service = new SubscriptionService();
            }
            return _instance;
        }

        public static function get isEnabledForAll():Boolean {
            return GLOBAL._flags["dave_club_enabled"] > 0;
        }

        public static function setRenewalDateDEBUG(param1:uint):void {
            _instance._renewalDate = param1;
            _instance.updateSubscriptionStatus();
        }

        public static function setExpirationDateDEBUG(param1:uint):void {
            _instance._expirationDate = param1;
            _instance.updateSubscriptionStatus();
        }

        public function get name():String {
            return "subscriptions";
        }

        public function get isSubscriptionActive():Boolean {
            return SubscriptionHandler.isEnabledForAll &&
                (GLOBAL._flags["dave_club_for_all"] > 0 || this.expirationDate > 0);
        }

        public function get renewalDate():uint {
            return this._renewalDate;
        }

        public function get expirationDate():uint {
            return uint(GLOBAL._flags["dave_club_until"]);
        }

        public function get service():SubscriptionService {
            return _instance._service;
        }

        public function initialize(param1:Object = null):void {
            if (!GLOBAL.isAtHome()) return;
            if (!SubscriptionHandler.isEnabledForAll) {
                this.updateRewards();
                return;
            }
            this.unlockTeaserInformation();
            this.addIcon();
            this._service.addEventListener(SubscriptionStatusEvent.STATUS_EVENT, this.recievedSubscriptionData);
            this._service.getSubscriptionData();
        }

        protected function recievedSubscriptionData(param1:SubscriptionStatusEvent):void {
            this._renewalDate = param1.renewalDate;
            this._expirationDate = param1.expirationDate;
            this.updateSubscriptionStatus();
        }

        private function updateSubscriptionStatus():void {
            this.updateRewards();
            if (this._icon) this._icon.update(this.isSubscriptionActive);
        }

        private function unlockTeaserInformation():void {
            var _loc1_:DAVEStatueReward = RewardHandler.instance.getRewardByID(DAVEStatueReward.ID) as DAVEStatueReward;
            if (_loc1_ == null || _loc1_.hasBeenApplied == false) {
                DAVEStatueReward.unlockTeaserInformation(this.showPromoPopup);
            }
        }

        private function addIcon():void {
            this._icon = new SubscriptionResourceIcon(this.isSubscriptionActive);
            UI2._top.addResourceBar(this._icon);
            this._icon.addEventListener(MouseEvent.CLICK, this.clickedIcon, false, 0, true);
        }

        protected function clickedIcon(param1:Event):void {
            this.showPromoPopup();
        }

        private function showControlPanel():void {
            var _loc1_:SubscriptionControlPanelPopup = new SubscriptionControlPanelPopup();
            POPUPS.Push(_loc1_);
            _loc1_.addEventListener(Event.CLOSE, this.clickedClosePanel);
            _loc1_.addEventListener(SubscriptionControlPanelPopup.PLACE_DAVE_STATUE, this.clickedPlace);
            _loc1_.addEventListener(SubscriptionControlPanelPopup.REMOVE_DAVE_STATUE, this.clickedRemove);
            _loc1_.addEventListener(SubscriptionControlPanelPopup.SAVE, this.clickedSave);
        }

        protected function clickedClosePanel(param1:Event):void {
            var _loc2_:SubscriptionControlPanelPopup = param1.target as SubscriptionControlPanelPopup;
            _loc2_.removeEventListener(Event.CLOSE, this.clickedClosePanel);
            _loc2_.removeEventListener(SubscriptionControlPanelPopup.PLACE_DAVE_STATUE, this.clickedPlace);
            _loc2_.removeEventListener(SubscriptionControlPanelPopup.REMOVE_DAVE_STATUE, this.clickedRemove);
            _loc2_.removeEventListener(SubscriptionControlPanelPopup.SAVE, this.clickedSave);
            POPUPS.Next();
        }

        protected function clickedPlace(param1:Event):void {
            LOGGER.StatB({"st1": "daves_club"}, "golden_dave_placed");
            BASE.addBuildingB(DAVEStatueReward.DAVE_STATUE_TYPE_ID, true);
        }

        protected function clickedRemove(param1:Event):void {
            var _loc2_:BFOUNDATION = DAVEStatueReward.findStatueRewardInWorld();
            if (_loc2_ != null) {
                _loc2_.RecycleC();
            }
        }

        protected function clickedSave(param1:Event):void {
            var _loc2_:SubscriptionControlPanelPopup = param1.target as SubscriptionControlPanelPopup;
            var _loc3_:Reward = RewardHandler.instance.getRewardByID(GoldenDAVEReward.ID);
            if (this.updateRewardValue(_loc3_, _loc2_.goldDavesToggle)) {
                if (_loc2_.goldDavesToggle) {
                    LOGGER.StatB({"st1": "daves_club"}, "dave_on");
                }
                else {
                    LOGGER.StatB({"st1": "daves_club"}, "dave_off");
                }
            }
            _loc3_ = RewardHandler.instance.getRewardByID(ExtraTilesReward.ID);
            this.updateRewardValue(_loc3_, _loc2_.bgTileSelected);
            POPUPS.Next();
            BASE.Save();
        }

        private function updateRewardValue(param1:Reward, param2:Number):Boolean {
            if (param1.value == param2) {
                return false;
            }
            param1.value = param2;
            RewardHandler.instance.applyReward(param1);
            return true;
        }

        public function showPromoPopup():void {
            if (this.isSubscriptionActive) {
                this.updateRewards();
                this.showControlPanel();
            }
            else {
                GLOBAL.Message(KEYS.Get("disabled_daveclub"));
            }
        }

        private function updateRewards():void {
            var _loc2_:Reward = null;
            var _loc1_:int = 0;
            while (_loc1_ < this._rewardIDs.length) {
                if (this.isSubscriptionActive) {
                    _loc2_ = RewardHandler.instance.updateExistingOrAddNewReward(this._rewardIDs[_loc1_]);
                    if (!_loc2_.hasBeenApplied) {
                        RewardHandler.instance.applyReward(_loc2_);
                    }
                }
                else {
                    RewardHandler.instance.removeRewardByID(this._rewardIDs[_loc1_]);
                }
                _loc1_++;
            }
        }

        public function importData(param1:Object):void {
            if (GLOBAL.isAtHome()) this.updateSubscriptionStatus();
        }

        public function exportData():Object {
            return null;
        }
    }
}
