package com.monsters.subscriptions.ui.controlPanel {
    import com.monsters.subscriptions.SubscriptionHandler;
    import flash.events.Event;
    import flash.events.MouseEvent;

    public class MembershipPopup extends subscriptions_membership_popup {
        public function MembershipPopup() {
            super();
            tTitle.htmlText = KEYS.Get("dc_panel_benefits");
            if (GLOBAL._flags["dave_club_for_all"] > 0) {
                tDescription.htmlText = KEYS.Get("dave_club_for_all");
                tRenew.visible = false;
            }
            else {
                tDescription.htmlText = KEYS.Get("dave_club_moderated");
                var expires:Date = new Date(SubscriptionHandler.instance.expirationDate * 1000);
                tRenew.htmlText = KEYS.Get("dc_benefits_expire", {"v1": expires.toLocaleDateString()});
            }
            bChange.visible = false;
            bCancel.visible = false;
            bClose.Highlight = true;
            bClose.buttonMode = true;
            bClose.Setup(KEYS.Get("btn_close"));
            bClose.addEventListener(MouseEvent.CLICK, this.Hide);
        }

        public function Hide(event:MouseEvent = null):void {
            dispatchEvent(new Event(Event.CLOSE));
        }
    }
}
