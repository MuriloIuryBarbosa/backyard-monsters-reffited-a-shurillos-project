package com.monsters.subscriptions {
    import flash.events.EventDispatcher;

    public class SubscriptionService extends EventDispatcher {
        public function getSubscriptionData():void {
            var status:SubscriptionStatusEvent = new SubscriptionStatusEvent(SubscriptionStatusEvent.STATUS_EVENT);
            status.expirationDate = uint(GLOBAL._flags["dave_club_until"]);
            dispatchEvent(status);
        }
    }
}
