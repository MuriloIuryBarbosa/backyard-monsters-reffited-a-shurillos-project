package com.monsters.maproom_inferno.views {
    import com.monsters.enums.EnumYardType;
    import flash.display.Sprite;
    import flash.events.Event;
    import flash.events.MouseEvent;
    import flash.text.TextField;
    import flash.text.TextFormat;

    public class InfernoMap2View extends Sprite {
        private static const WIDTH:int = 710;
        private static const HEIGHT:int = 500;
        private static const TILE_WIDTH:int = 28;
        private static const TILE_HEIGHT:int = 31;

        private var tiles:Sprite = new Sprite();
        private var heading:TextField;
        private var status:TextField;
        private var details:TextField;
        private var viewTribeButton:Sprite;
        private var selectedTribe:Object;
        private var world:Object;
        private var center:Object;
        private var home:Object;
        private var pending:Boolean;
        private var closed:Boolean;
        private var onClose:Function;
        private var onClassic:Function;

        public function InfernoMap2View(close:Function, classic:Function) {
            super();
            this.onClose = close;
            this.onClassic = classic;
            graphics.lineStyle(2, 0xA66A42);
            graphics.beginFill(0x211916);
            graphics.drawRoundRect(0, 0, WIDTH, HEIGHT, 15, 15);
            graphics.endFill();

            heading = label(text("inferno_map2_title", "Inferno Map 2"), 20, 18, 490, 30, 20, true);
            status = label("", 20, 53, 668, 23, 13);
            var mapFrame:Sprite = new Sprite();
            mapFrame.graphics.beginFill(0x100D0C);
            mapFrame.graphics.drawRoundRect(0, 0, 431, 365, 10, 10);
            mapFrame.graphics.endFill();
            mapFrame.x = 18;
            mapFrame.y = 84;
            addChild(mapFrame);
            tiles.x = 70;
            tiles.y = 92;
            addChild(tiles);

            label(text("inferno_map2_sector", "Sector"), 465, 90, 220, 25, 17, true);
            details = label(text("inferno_map2_select", "Select a sector to inspect it."), 465, 121, 220, 125, 14);
            details.wordWrap = true;
            details.multiline = true;
            viewTribeButton = button(text("inferno_map2_view_tribe", "View tribe"), 465, 225, 220, viewTribe);
            viewTribeButton.visible = false;
            label(text("inferno_map2_home", "Home yard"), 475, 270, 205, 23, 13);
            legend(465, 276, 0x76B65B);
            label(text("inferno_map2_player", "Player yard"), 475, 296, 205, 23, 13);
            legend(465, 302, 0xB48D61);
            label(text("inferno_map2_tribe", "Moloch tribe"), 475, 322, 205, 23, 13);
            legend(465, 328, 0xAB513B);
            label(text("inferno_map2_outpost", "Outpost"), 475, 348, 205, 23, 13);
            legend(465, 354, 0x9A79D9);

            button("←", 20, 460, 40, function():void { move(-5, 0); });
            button("↑", 65, 460, 40, function():void { move(0, -5); });
            button("↓", 110, 460, 40, function():void { move(0, 5); });
            button("→", 155, 460, 40, function():void { move(5, 0); });
            button(text("inferno_map2_home", "Home yard"), 205, 460, 105, goHome);
            button(text("inferno_map2_refresh", "Refresh"), 317, 460, 115, refresh);
            button(text("inferno_map2_classic", "Map 1"), 465, 414, 108, this.onClassic);
            button(KEYS.Get("btn_close"), 580, 414, 108, this.onClose);
            addEventListener(Event.ADDED_TO_STAGE, added);
        }

        private static function text(key:String, fallback:String):String {
            var value:String = KEYS.Get(key);
            return value == key ? fallback : value;
        }

        private function added(event:Event):void {
            removeEventListener(Event.ADDED_TO_STAGE, added);
            stage.addEventListener(Event.RESIZE, resize);
            resize();
        }

        private function resize(event:Event = null):void {
            var available:Number = Math.min((GLOBAL._SCREEN.width - 20) / WIDTH, (GLOBAL._SCREEN.height - 20) / HEIGHT);
            scaleX = scaleY = Math.min(1, Math.max(0.4, available));
            x = GLOBAL._SCREENCENTER.x - WIDTH * scaleX / 2;
            y = GLOBAL._SCREENCENTER.y - HEIGHT * scaleY / 2;
        }

        private function label(value:String, px:int, py:int, w:int, h:int, size:int, bold:Boolean = false):TextField {
            var field:TextField = new TextField();
            field.defaultTextFormat = new TextFormat("Arial", size, 0xF4E8D9, bold);
            field.selectable = false;
            field.mouseEnabled = false;
            field.x = px;
            field.y = py;
            field.width = w;
            field.height = h;
            field.text = value;
            addChild(field);
            return field;
        }

        private function legend(px:int, py:int, color:uint):void {
            graphics.beginFill(color);
            graphics.drawRect(px, py, 8, 8);
            graphics.endFill();
        }

        private function button(value:String, px:int, py:int, w:int, action:Function):Sprite {
            var control:Sprite = new Sprite();
            control.graphics.lineStyle(1, 0xA66A42);
            control.graphics.beginFill(0x493024);
            control.graphics.drawRoundRect(0, 0, w, 29, 5, 5);
            control.graphics.endFill();
            control.x = px;
            control.y = py;
            control.buttonMode = true;
            control.mouseChildren = false;
            var caption:TextField = label(value, 0, 4, w, 24, 12, true);
            var format:TextFormat = caption.defaultTextFormat;
            format.align = "center";
            caption.setTextFormat(format);
            control.addChild(caption);
            control.addEventListener(MouseEvent.CLICK, function(event:MouseEvent):void { action(); });
            addChild(control);
            return control;
        }

        public function open():void {
            request("enter", {});
        }

        private function refresh():void {
            if (!world) open();
            else request("area", { x: center.x, y: center.y });
        }

        private function goHome():void {
            if (world) request("area", { x: home.x, y: home.y });
        }

        private function move(dx:int, dy:int):void {
            if (!world) return;
            request("area", { x: (center.x + dx + world.width) % world.width,
                    y: (center.y + dy + world.height) % world.height });
        }

        private function request(method:String, data:Object):void {
            if (closed || pending) return;
            selectedTribe = null;
            viewTribeButton.visible = false;
            details.text = text("inferno_map2_select", "Select a sector to inspect it.");
            pending = true;
            status.text = text("inferno_map2_loading", "Loading map...");
            new URLLoaderApi().invokeApiRequest(GLOBAL._apiURL + "bm/inferno/map2/" + method, data, "POST",
                function(response:Object):void {
                    if (closed) return;
                    pending = false;
                    if (response.error) { status.text = String(response.error); return; }
                    render(response);
                }, function():void {
                    if (closed) return;
                    pending = false;
                    status.text = text("inferno_map2_failed", "Could not load this sector. Try refreshing.");
                });
        }

        private function render(data:Object):void {
            world = data.world;
            center = data.center;
            home = data.home;
            heading.text = text("inferno_map2_title", "Inferno Map 2") + " · " + world.name;
            status.text = center.x + ", " + center.y + "   ·   " + text("inferno_map2_home", "Home yard") + " " + home.x + ", " + home.y;
            while (tiles.numChildren > 0) tiles.removeChildAt(0);
            var length:int = data.radius * 2 + 1;
            for (var i:int = 0; i < data.cells.length; i++) {
                var cell:Object = data.cells[i];
                var column:int = i % length;
                var row:int = int(i / length);
                var tile:Sprite = tileFor(cell);
                tile.x = column * TILE_WIDTH;
                tile.y = row * TILE_HEIGHT + (int(cell.x) & 1) * 15;
                tiles.addChild(tile);
            }
        }

        private function tileFor(cell:Object):Sprite {
            var tile:Sprite = new Sprite();
            var color:uint = cell.terrainHeight > 99 ? 0x49312A : 0x251516;
            switch (cell.kind) {
                case "yard": color = cell.player.own ? 0x76B65B : 0xB48D61; break;
                case "outpost": color = 0x9A79D9; break;
                case "tribe": color = 0xAB513B; break;
            }
            tile.graphics.lineStyle(1, 0x2B1B16);
            tile.graphics.beginFill(color);
            tile.graphics.moveTo(9, 0);
            tile.graphics.lineTo(27, 0);
            tile.graphics.lineTo(35, 15);
            tile.graphics.lineTo(27, 30);
            tile.graphics.lineTo(9, 30);
            tile.graphics.lineTo(0, 15);
            tile.graphics.lineTo(9, 0);
            tile.graphics.endFill();
            tile.buttonMode = true;
            tile.addEventListener(MouseEvent.CLICK, function(event:MouseEvent):void { inspect(cell); });
            return tile;
        }

        private function inspect(cell:Object):void {
            if (pending || closed) return;
            selectedTribe = cell.kind == "tribe" ? cell.tribe : null;
            viewTribeButton.visible = selectedTribe != null;
            var prefix:String = cell.x + ", " + cell.y + "\n";
            if (cell.kind == "yard") details.text = prefix + cell.player.name + "\n" + text("inferno_map2_level", "Level") + " " + cell.player.level;
            else if (cell.kind == "outpost") details.text = prefix + text("inferno_map2_outpost", "Outpost") + "\n" + cell.outpost.name;
            else if (selectedTribe) details.text = prefix + text("inferno_map2_tribe", "Moloch tribe") + "\n" + text("inferno_map2_site", "Potential outpost site") + "\n" + text("inferno_map2_buildings", "Buildings") + ": " + selectedTribe.buildings;
            else details.text = prefix + text("inferno_map2_empty", "Terrain");
        }

        private function viewTribe():void {
            if (closed || pending || !selectedTribe) return;
            MAPROOM_INFERNO._visitingFriend = false;
            BASE.LoadBase(null, 0, Number(selectedTribe.baseid), GLOBAL.e_BASE_MODE.IWMVIEW, false, EnumYardType.INFERNO_YARD);
        }

        public function dispose():void {
            closed = true;
            if (stage) stage.removeEventListener(Event.RESIZE, resize);
        }
    }
}
