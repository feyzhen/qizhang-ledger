package net.ankio.ledger.core

/** Parses the system `enabled_accessibility_services` setting without touching Android APIs. */
object AccessibilityGrant {
    /** True when the colon-separated setting still lists the manifest service component. */
    fun contains(enabledServices: String?, packageName: String, serviceClassName: String): Boolean {
        if (enabledServices.isNullOrBlank() || packageName.isEmpty() || serviceClassName.isEmpty()) return false
        return enabledServices.split(':').any { entry ->
            val slash = entry.indexOf('/')
            if (slash <= 0 || slash == entry.length - 1) return@any false
            if (entry.substring(0, slash) != packageName) return@any false
            val className = entry.substring(slash + 1).let { name ->
                when {
                    name.startsWith('.') -> packageName + name
                    !name.contains('.') -> "$packageName.$name"
                    else -> name
                }
            }
            className == serviceClassName
        }
    }
}
