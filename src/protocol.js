// 패킷 프레이밍: [uint16 big-endian 길이][UTF-8 JSON 본문]
// AS3 의 socket.writeUTF(str) / socket.readUTF() 와 바이트 단위로 같은 형식이다.

export const MAX_PAYLOAD = 0xffff;

export function encode(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  if (body.length > MAX_PAYLOAD) throw new Error(`packet too large: ${body.length}`);
  const header = Buffer.alloc(2);
  header.writeUInt16BE(body.length, 0);
  return Buffer.concat([header, body]);
}

/** TCP 스트림 조각을 받아 완성된 JSON 객체 단위로 콜백을 호출한다. */
export class FrameDecoder {
  constructor() {
    this.buf = Buffer.alloc(0);
  }

  /** @returns {Array<object>} 이번에 완성된 메시지들. JSON 파싱 실패 시 throw. */
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    while (this.buf.length >= 2) {
      const len = this.buf.readUInt16BE(0);
      if (this.buf.length < 2 + len) break;
      const text = this.buf.toString('utf8', 2, 2 + len);
      this.buf = this.buf.subarray(2 + len);
      out.push(JSON.parse(text));
    }
    return out;
  }
}
