import { SecretCipher } from "./secret-cipher";

describe("SecretCipher", () => {
  const key = "0123456789abcdef0123456789abcdef"; // 32 bytes en el constructor de prueba
  const cipher = new SecretCipher(key);

  it("descifra exactamente lo que cifró", () => {
    const plain = "JBSWY3DPEHPK3PXP";
    const encrypted = cipher.encrypt(plain);
    expect(encrypted).not.toBe(plain);
    expect(cipher.decrypt(encrypted)).toBe(plain);
  });

  it("produce un texto cifrado distinto cada vez (IV aleatorio)", () => {
    const plain = "JBSWY3DPEHPK3PXP";
    expect(cipher.encrypt(plain)).not.toBe(cipher.encrypt(plain));
  });
});
