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
        const section = Object.prototype.hasOwnProperty.call(raw_variables, key) ? 'variables' : 'units'
        a.assert(!a.math_constants.has(key), `Field "${section}.${key}" cannot redefine mathjs constant "${key}"!`)
        units[key] = a.sane(val, `${section}.${key}`, 'number')(units)
    }
    return units
}