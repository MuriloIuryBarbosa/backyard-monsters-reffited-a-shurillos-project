package com.monsters.chat.impl.ws {
    import flash.events.Event;
    import flash.events.IOErrorEvent;
    import flash.events.SecurityErrorEvent;
    import flash.events.TimerEvent;
    import flash.net.URLLoader;
    import flash.net.URLRequest;
    import flash.net.URLRequestMethod;
    import flash.utils.Timer;

    internal class LauncherChatTransport {
        private static var sequence:Number = 0;
        private const timer:Timer = new Timer(500);
        private const pending:Array = [];
        private var url:String;
        private var opened:Function;
        private var received:Function;
        private var closed:Function;
        private var id:Number;
        private var loader:URLLoader;
        private var isOpen:Boolean = false;

        public function LauncherChatTransport(bootstrapUrl:String, opened:Function, received:Function, closed:Function) {
            this.url = bootstrapUrl.replace(/session$/, "chat");
            this.opened = opened;
            this.received = received;
            this.closed = closed;
            this.timer.addEventListener(TimerEvent.TIMER, poll);
        }

        public function connect():void {
            id = ++sequence;
            timer.start();
            exchange("open");
        }

        public function send(payload:String):void {
            if (!timer.running || !isOpen) return;
            if (pending.length >= 64) {
                fail();
                return;
            }
            pending.push(payload);
            poll();
        }

        public function disconnect():void {
            if (!timer.running) return;
            timer.stop();
            pending.length = 0;
            isOpen = false;
            if (loader) {
                var current:URLLoader = loader;
                releaseLoader();
                try { current.close(); }
                catch (error:Error) { }
            }
            var closer:URLLoader = new URLLoader();
            closer.addEventListener(IOErrorEvent.IO_ERROR, ignoreCloseError);
            closer.addEventListener(SecurityErrorEvent.SECURITY_ERROR, ignoreCloseError);
            try { closer.load(request("close", [])); }
            catch (error:Error) { }
        }

        private function poll(event:TimerEvent = null):void {
            if (timer.running && !loader) exchange("poll");
        }

        private function request(action:String, messages:Array):URLRequest {
            var result:URLRequest = new URLRequest(url);
            result.method = URLRequestMethod.POST;
            result.contentType = "text/plain";
            result.data = JSON.stringify({id:id, action:action, messages:messages});
            return result;
        }

        private function exchange(action:String):void {
            loader = new URLLoader();
            loader.addEventListener(Event.COMPLETE, onExchange);
            loader.addEventListener(IOErrorEvent.IO_ERROR, fail);
            loader.addEventListener(SecurityErrorEvent.SECURITY_ERROR, fail);
            try { loader.load(request(action, pending.splice(0, 8))); }
            catch (error:Error) { fail(); }
        }

        private function onExchange(event:Event):void {
            var payload:String = String(loader.data);
            releaseLoader();
            var reply:Object;
            try { reply = JSON.parse(payload); }
            catch (error:Error) { fail(); return; }
            if (!reply || !(reply.messages is Array)) { fail(); return; }

            if (reply.state == "open" && !isOpen) {
                isOpen = true;
                opened();
            }
            for each (var message:String in reply.messages) {
                if (!timer.running) return;
                received(message);
            }
            if (reply.state == "closed") fail();
        }

        private function releaseLoader():void {
            loader.removeEventListener(Event.COMPLETE, onExchange);
            loader.removeEventListener(IOErrorEvent.IO_ERROR, fail);
            loader.removeEventListener(SecurityErrorEvent.SECURITY_ERROR, fail);
            loader = null;
        }

        private function fail(event:Event = null):void {
            if (event && event.currentTarget == loader) releaseLoader();
            if (!timer.running) return;
            disconnect();
            closed("Chat connection closed");
        }

        private function ignoreCloseError(event:Event):void { }
    }
}
