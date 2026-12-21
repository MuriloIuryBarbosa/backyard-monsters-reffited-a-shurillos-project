package com.monsters.baseplanner {
    import com.monsters.baseplanner.events.BasePlannerServiceEvent;
    import flash.events.EventDispatcher;

    public class BasePlannerService extends EventDispatcher {

        public function BasePlannerService() {
            super();
            this.yard = BASE.isMainYardInfernoOnly ? "inferno" : "main";
        }

        private var yard:String;
        private var requestId:uint = 0;

        public function saveTemplate(baseTemplate:BaseTemplate, slotId:uint, onSaved:Function = null):void {
            var revision:uint = ++this.requestId;
            new URLLoaderApi().invokeApiRequest(GLOBAL._apiURL + "bm/yardplanner/savetemplate", {
                    "yard": this.yard,
                    "slotid": slotId,
                    "name": baseTemplate.name,
                    "data": JSON.stringify(baseTemplate.exportData())
                }, "POST", function(serverData:Object):void {
                    if (serverData.error) {
                        GLOBAL.Message(String(serverData.error));
                        return;
                    }
                    if (revision == requestId) loadedTemplates(serverData);
                    if (onSaved != null) onSaved();
                });
            print("saving \'" + baseTemplate.name + "\' in slot " + slotId);
        }

        public function loadTemplates():void {
            var revision:uint = ++this.requestId;
            new URLLoaderApi().invokeApiRequest(GLOBAL._apiURL + "bm/yardplanner/gettemplates?yard=" + this.yard, null, "GET", function(serverData:Object):void {
                    if (revision == requestId && !serverData.error) loadedTemplates(serverData);
                });
            print("loading template list from the server");
        }

        private function loadedTemplates(serverData:Object):void {
            var template:Object = null;
            var slotIndex:int = 0;
            var slotId:uint = 0;
            var baseTemplate:BaseTemplate = null;
            var baseTemplateList:Vector.<BaseTemplate> = new Vector.<BaseTemplate>(BasePlanner.slots, true);
            for each (template in serverData) {
                if (!(template is Number)) {
                    baseTemplate = new BaseTemplate();
                    slotId = uint(template.slotid);
                    baseTemplate.name = template.name;
                    baseTemplate.slot = slotId;
                    var layout:Object = template.data is String ? JSON.parse(template.data) : template.data;
                    if (layout == null) continue;
                    baseTemplate.importData(layout);
                    if (slotId < baseTemplateList.length) {
                        baseTemplateList[slotId] = baseTemplate;
                    }
                }
            }
            slotIndex = int(baseTemplateList.length - 1);
            while (slotIndex >= 0) {
                if (!baseTemplateList[slotIndex]) {
                    baseTemplateList[slotIndex] = new BaseTemplate("Slot" + (slotIndex + 1).toString());
                }
                slotIndex--;
            }
            print("new template list is " + baseTemplateList);
            dispatchEvent(new BasePlannerServiceEvent(BasePlannerServiceEvent.LOADED_TEMPLATES_LIST, baseTemplateList));
        }

    }
}
