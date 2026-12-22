package expo.modules.hisabsms

/**
 * Keeps only messages that look like money moving, so personal SMS never reach the app.
 * Mirrors AMOUNT, NOT_A_TRANSACTION and PROMOTION in src/lib/sms.ts; the app parses the details.
 */
object SmsFilter {
  private val AMOUNT = Regex("""(?:npr|rs|inr|रु|रू)\.?\s*:?\s*[0-9]""", RegexOption.IGNORE_CASE)
  private val NOT_A_TRANSACTION =
    Regex("""\b(otp|one[\s-]?time|password|pin code|verification code)\b""", RegexOption.IGNORE_CASE)
  private val PROMOTION = Regex(
    """\b(congrat\w*|eligible|offers?|apply now|visit (?:our|the|nearest)|exchange bonus|limited time|hurry)\b""",
    RegexOption.IGNORE_CASE
  )

  fun isMoneyMessage(body: String): Boolean =
    AMOUNT.containsMatchIn(body) && !NOT_A_TRANSACTION.containsMatchIn(body) && !PROMOTION.containsMatchIn(body)
}
