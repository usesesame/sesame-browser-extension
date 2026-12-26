const STRONG_CODE_WORDS = /\bone time\b|\botp\b|\b2fa\b|\bmfa\b|\btwo factor\b|\bauthenticator\b|\b(?:sms|text|verification|verify|confirmation|authentication|auth) (?:code|pin)\b/
const ONE_TIME_HINT = /one[\s_-]?time|\botp\b|verification|verify|auth(?:entication)?[\s_-]?code|2fa|\bmfa\b|security[\s_-]?code/
const SMS_CODE = /短信验证码|短信驗證碼|簡訊驗證碼/
const CODE_WORD = /(?<![a-z])(?:code|pin)(?![a-z])/
const DELIVERY_WORDS = /\b(?:sms|text message|texted|emailed|sent|we sent|from your (?:phone|email|app))\b/

export function declaresOneTimeCode(autocomplete: string): boolean {
  return autocomplete.toLowerCase().split(/\s+/).includes('one-time-code')
}

export function hasOneTimeCodeHint(hint: string): boolean {
  return ONE_TIME_HINT.test(hint.toLowerCase()) || SMS_CODE.test(hint)
}

export function looksLikeOneTimeCode(hint: string, currentPassword = false): boolean {
  const words = hint.toLowerCase().replace(/[\s_-]+/g, ' ')
  if (/\bpasscode\b/.test(words) && (!currentPassword || DELIVERY_WORDS.test(words) || /\b(?:verification|verify)\b/.test(words))) return true
  return SMS_CODE.test(words) || STRONG_CODE_WORDS.test(words) || (CODE_WORD.test(words) && DELIVERY_WORDS.test(words))
}
