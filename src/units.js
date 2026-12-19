const u = require('./utils')
const a = require('./assert')

const default_units = {
    U: 19.05,
    u: 19,
    cx: 18,
    cy: 17,
    $default_stagger: 0,
    $default_spread: 'u',
    $default_splay: 0,
    $default_height: 'u-1',
    $default_width: 'u-1',
    $default_padding: 'u',
    $default_autobind: 10
}

exports.parse = (config = {}) => {
    const raw_units = a.sane(config.units || {}, 'units', 'object')()
    const raw_variables = a.sane(config.variables || {}, 'variables', 'object')()
    const merged = {...default_units, ...raw_units, ...raw_variables}
    const units = {}
    for (const [key, val] of Object.entries(merged)) {
        const section = u.has(raw_variables, key) ? 'variables' : 'units'
        a.assert(!a.math_constants.has(key), `Field "${section}.${key}" cannot redefine mathjs constant "${key}"!`)
        // predefined units feed number fields directly, while custom ones can also be flags
        const field = `${section}.${key}`
        const check = u.has(default_units, key) ? a.sane(val, field, 'number') : a.num_or_flag(val, field)
        units[key] = check(units)
    }
    return units
}