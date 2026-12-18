package othello.net {
    import flash.events.Event;

    public class OthelloMessageEvent extends Event {
        public var data:Object;

        public function OthelloMessageEvent(type:String, data:Object) {
            super(type);
            this.data = data;
        }

        override public function clone():Event {
            return new OthelloMessageEvent(type, data);
        }
    }
}
