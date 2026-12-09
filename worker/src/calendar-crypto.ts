// AES-GCM with random IV; the encryption key is a separate Cloudflare secret.
function bytesToBase64(bytes: Uint8Array): string { return btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')) }
function base64ToBytes(value: string): Uint8Array { return Uint8Array.from(atob(value), c => c.charCodeAt(0)) }
async function keyFromSecret(secret: string): Promise<CryptoKey> {
  // Require a 32-byte key encoded as 64 hexadecimal characters.
  if (!/^[a-fA-F0-9]{64}$/.test(secret)) throw new Error('CALENDAR_ENCRYPTION_KEY must be 64 hex characters')
  const bytes = Uint8Array.from(secret.match(/../g)!, h => parseInt(h,16))
  return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt'])
}
export async function encryptCalendarPassword(password:string, secret:string):Promise<string> {
  const key=await keyFromSecret(secret), iv=crypto.getRandomValues(new Uint8Array(12))
  const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(password)))
  return `${bytesToBase64(iv)}.${bytesToBase64(encrypted)}`
}
export async function decryptCalendarPassword(value:string, secret:string):Promise<string> {
  const [iv,data]=value.split('.')
  if (!iv||!data) throw new Error('Invalid encrypted calendar credential')
  const key=await keyFromSecret(secret)
  const decrypted=await crypto.subtle.decrypt({name:'AES-GCM',iv:base64ToBytes(iv)},key,base64ToBytes(data))
  return new TextDecoder().decode(decrypted)
}
