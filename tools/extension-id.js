'use strict';

// 由打包私钥计算 Edge/Chrome 扩展 ID：
// ID = SHA256(DER 编码公钥) 的前 16 字节，十六进制 0-f 映射到 a-p
const fs = require('fs');
const crypto = require('crypto');

const file = process.argv[2];
if (!file) {
  console.error('用法：node extension-id.js <extension-key.pem>');
  process.exit(1);
}

try {
  const pem = fs.readFileSync(file, 'utf8');
  const priv = crypto.createPrivateKey(pem);
  const der = crypto.createPublicKey(priv).export({ type: 'spki', format: 'der' });
  const hex = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
  const id = [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
  console.log(id);
} catch (e) {
  console.error('计算扩展 ID 失败：' + (e.message || e));
  process.exit(1);
}
