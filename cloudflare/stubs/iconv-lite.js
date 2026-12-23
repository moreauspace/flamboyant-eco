function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) return Buffer.from(input);
  return Buffer.from(String(input || ""), "utf8");
}

function decode(input) {
  return toBuffer(input).toString("utf8");
}

function encode(input) {
  return Buffer.from(String(input || ""), "utf8");
}

function encodingExists() {
  return true;
}

function getDecoder() {
  return {
    write(buf) {
      return decode(buf);
    },
    end() {
      return "";
    },
  };
}

function getEncoder() {
  return {
    write(str) {
      return encode(str);
    },
    end() {
      return Buffer.alloc(0);
    },
  };
}

module.exports = {
  decode,
  encode,
  encodingExists,
  getDecoder,
  getEncoder,
};
