import { DEFAULT_PASSWORD_STYLE, type PasswordStyle } from '../protocol/native'

export const REGISTRATION_CHOICES = [
  ['characters:20', '20 characters'],
  ['characters:16', '16 characters'],
  ['characters:24', '24 characters'],
  ['characters:32', '32 characters'],
  ['passphrase:5', '5-word passphrase'],
  ['passphrase:6', '6-word passphrase'],
  ['passphrase:7', '7-word passphrase'],
] as const

export function registrationChoiceStyle(value: string): PasswordStyle {
  const passphrase = /^passphrase:(\d+)$/.exec(value)
  if (passphrase) return { style: 'passphrase', size: Number(passphrase[1]) }
  const characters = /^characters:(\d+)$/.exec(value)
  return characters ? { style: 'characters', size: Number(characters[1]) } : DEFAULT_PASSWORD_STYLE
}
