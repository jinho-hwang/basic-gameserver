package othello.net {
    import flash.events.Event;
    import flash.events.EventDispatcher;
    import flash.events.IOErrorEvent;
    import flash.events.ProgressEvent;
    import flash.events.SecurityErrorEvent;
    import flash.events.TimerEvent;
    import flash.net.SecureSocket;
    import flash.net.Socket;
    import flash.utils.Timer;

    /**
     * 오델로 서버 접속용 AIR 소켓 클라이언트.
     * 패킷 형식: [uint16 길이][UTF-8 JSON] = socket.writeUTF / readUTF 와 동일.
     *
     * 사용:
     *   var c:OthelloClient = new OthelloClient();
     *   c.addEventListener(OthelloClient.MESSAGE, function(e:OthelloMessageEvent):void {
     *       trace(e.data.type, JSON.stringify(e.data));
     *   });
     *   c.addEventListener(Event.CONNECT, function(e:Event):void {
     *       if (!c.isReconnecting) c.send({type: "login", name: "player1"});
     *   });
     *   c.connect("basic-games.com", 9443);   // 도메인이면 TLS(SecureSocket)로 암호화
     *   c.connect("127.0.0.1", 9000);         // IP/localhost는 평문(로컬 개발용)
     *   c.send({type: "quick_match"});
     *   c.send({type: "move", x: 3, y: 2});
     *
     * 자동 재접속:
     *   login_ok 로 받은 token 을 기억해 두었다가, 연결이 예기치 않게 끊기면
     *   RETRY_MS 간격으로 다시 접속해서 {type:"reconnect", token} 을 보낸다.
     *   성공하면 서버가 reconnect_ok(현재 방/판 상태 포함)를 보내므로 그걸로 화면을 다시 그리면 된다.
     *   서버가 BAD_TOKEN 을 주면(유예시간 초과) 재시도를 멈추고 RECONNECT_FAILED 를 보낸다.
     */
    public class OthelloClient extends EventDispatcher {
        public static const MESSAGE:String = "othelloMessage";
        public static const RECONNECTING:String = "othelloReconnecting";
        public static const RECONNECT_FAILED:String = "othelloReconnectFailed";

        public static const RETRY_MS:int = 2000;
        public static const MAX_RETRIES:int = 15; // 서버 기본 유예 30초에 맞춤

        public var autoReconnect:Boolean = true;

        /** 지금 연결이 TLS(암호화)인지 */
        public var secure:Boolean = false;

        private var socket:Socket;
        private var pendingLength:int = -1; // 길이 헤더는 읽었는데 본문이 덜 온 경우
        private var host:String;
        private var port:int;
        private var token:String = null;
        private var closingByUser:Boolean = false;
        private var reconnecting:Boolean = false;
        private var retries:int = 0;
        private var retryTimer:Timer = new Timer(RETRY_MS, 1);

        public function OthelloClient() {
            retryTimer.addEventListener(TimerEvent.TIMER_COMPLETE, function(e:TimerEvent):void { openSocket(); });
        }

        public function connect(host:String, port:int):void {
            this.host = host;
            this.port = port;
            secure = useTls(host);
            closingByUser = false;
            reconnecting = false;
            token = null;
            openSocket();
        }

        /**
         * 도메인 이름이면 TLS로 접속한다. 인증서는 도메인 이름으로 검증되므로 IP로는 TLS 검증이 되지 않는다.
         * IP 주소나 localhost는 평문(로컬 개발·테스트용).
         */
        public static function useTls(host:String):Boolean {
            if (host == "localhost") return false;
            if (/^[0-9.]+$/.test(host)) return false;   // IPv4
            if (host.indexOf(":") >= 0) return false;   // IPv6
            return SecureSocket.isSupported;
        }

        /** 사용자가 직접 끊는 경우. 자동 재접속하지 않는다. */
        public function close():void {
            closingByUser = true;
            retryTimer.reset();
            if (socket && socket.connected) socket.close();
        }

        public function get connected():Boolean {
            return socket != null && socket.connected;
        }

        /** Event.CONNECT 시점에 true 면 login 대신 reconnect 를 이미 보내고 있다는 뜻 */
        public function get isReconnecting():Boolean {
            return reconnecting;
        }

        public function send(msg:Object):void {
            if (!connected) return;
            socket.writeUTF(JSON.stringify(msg));
            socket.flush();
        }

        /** 테스트용: 네트워크가 갑자기 끊긴 것처럼 소켓을 닫고 자동 재접속을 시작한다 */
        public function simulateDrop():void {
            if (socket && socket.connected) socket.close();
            tryReconnect();
        }

        private function openSocket():void {
            if (socket) {
                socket.removeEventListener(Event.CONNECT, onConnect);
                socket.removeEventListener(Event.CLOSE, onClose);
                socket.removeEventListener(IOErrorEvent.IO_ERROR, onError);
                socket.removeEventListener(SecurityErrorEvent.SECURITY_ERROR, onError);
                socket.removeEventListener(ProgressEvent.SOCKET_DATA, onData);
                try { socket.close(); } catch (e:Error) {}
            }
            pendingLength = -1;
            socket = secure ? new SecureSocket() : new Socket();
            socket.addEventListener(Event.CONNECT, onConnect);
            socket.addEventListener(Event.CLOSE, onClose);
            socket.addEventListener(IOErrorEvent.IO_ERROR, onError);
            socket.addEventListener(SecurityErrorEvent.SECURITY_ERROR, onError);
            socket.addEventListener(ProgressEvent.SOCKET_DATA, onData);
            socket.connect(host, port);
        }

        private function onConnect(e:Event):void {
            if (reconnecting) send({type: "reconnect", token: token});
            dispatchEvent(e.clone());
        }

        private function onClose(e:Event):void {
            dispatchEvent(e.clone());
            tryReconnect();
        }

        private function onError(e:Event):void {
            dispatchEvent(e.clone());
            tryReconnect();
        }

        private function tryReconnect():void {
            if (closingByUser || !autoReconnect || token == null) return;
            if (!reconnecting) {
                reconnecting = true;
                retries = 0;
            }
            if (retries >= MAX_RETRIES) {
                giveUp();
                return;
            }
            retries++;
            dispatchEvent(new Event(RECONNECTING));
            retryTimer.reset();
            retryTimer.start();
        }

        private function giveUp():void {
            reconnecting = false;
            token = null;
            retryTimer.reset();
            dispatchEvent(new Event(RECONNECT_FAILED));
        }

        private function onData(e:ProgressEvent):void {
            // TCP는 패킷이 쪼개지거나 붙어서 올 수 있으므로 길이 기준으로 잘라 읽는다
            while (true) {
                if (pendingLength < 0) {
                    if (socket.bytesAvailable < 2) return;
                    pendingLength = socket.readUnsignedShort();
                }
                if (socket.bytesAvailable < pendingLength) return;
                var text:String = socket.readUTFBytes(pendingLength);
                pendingLength = -1;
                var msg:Object = JSON.parse(text);

                if (msg.type == "login_ok" || msg.type == "reconnect_ok") {
                    token = msg.token;
                    reconnecting = false;
                    retries = 0;
                } else if (msg.type == "error" && msg.code == "BAD_TOKEN" && reconnecting) {
                    giveUp();
                    return;
                }
                dispatchEvent(new OthelloMessageEvent(MESSAGE, msg));
            }
        }
    }
}
