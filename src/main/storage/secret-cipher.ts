/** Encryption a secret store needs; injected so tests need no Electron. */
export interface SecretCipher {
  available(): Promise<boolean>
  encrypt(text: string): Promise<Buffer>
  decrypt(data: Buffer): Promise<string>
}
