const m = require('makerjs')
const mathjs = require('mathjs')

const assert = exports.assert = (exp, msg) => {
    if (!exp) {
        throw new Error(msg)
    }
}

// trigonometry solvers from makerjs, callable from any math expression

const solver_args = (fn, args, names) => {
    assert(args.length === 3, `Function "${fn}" expects 3 arguments, got ${args.length}!`)
    for (const [index, arg] of args.entries()) {
        assert(typeof arg === 'number' && Number.isFinite(arg) && arg > 0, `Argument "${names[index]}" of "${fn}" must be a positive finite number!`)
    }
    return args
}

const solvers = {
    // the angle (in degrees) opposite the first side
    triangle_sss: (...args) => {
        const sides = solver_args('triangle_sss', args, ['opposite_side', 'side', 'other_side'])
        const msg = 'Sides in "triangle_sss" must form a numerically resolvable non-degenerate triangle!'
        // normalizing by the longest side keeps the squares within floating point range
        const longest = Math.max(...sides)
        const [opposite_side, side, other_side] = sides.map(val => val / longest)
        assert(opposite_side < side + other_side && side < opposite_side + other_side && other_side < opposite_side + side, msg)
        const angle = m.solvers.solveTriangleSSS(opposite_side, side, other_side)
        assert(angle > 0 && angle < 180, msg)
        return angle
    },
    // the length opposite the first angle, with the side being between the two angles
    triangle_asa: (...args) => {
        const [opposite_angle, side, other_angle] = solver_args('triangle_asa', args, ['opposite_angle', 'side', 'other_angle'])
        const third_angle = 180 - opposite_angle - other_angle
        assert(third_angle > 0 && third_angle < 180, 'Angles in "triangle_asa" must form a numerically resolvable triangle with a sum below 180 degrees!')
        const length = m.solvers.solveTriangleASA(opposite_angle, side, other_angle)
        assert(Number.isFinite(length) && length > 0, 'Result of "triangle_asa" must be a positive finite number!')
        return length
    }
}

// a private mathjs instance, so the solvers don't leak into the global one
const math = mathjs.create(mathjs.all)
math.import(solvers)

// built-in constants (like e or pi), which units and variables must not redefine,
// plus the keywords that mathjs parses specially or never reads from the scope
exports.math_constants = new Set([
    ...Object.entries(math)
        .filter(([, val]) => typeof val === 'number' || Boolean(val && val.isComplex))
        .map(([key]) => key),
    'true', 'false', 'null', 'undefined', 'end'
])

const mathnum = exports.mathnum = raw => units => {
    return math.evaluate(`${raw}`, units || {})
}

// the type as written, so a string stays a string even if it would evaluate as math
const type = exports.type = val => {
    if (Array.isArray(val)) return 'array'
    if (val === null) return 'null'
    return typeof val
}

// numbers can also be written as math, so only fields expecting a number try to evaluate strings
const is_num = exports.is_num = val => units => {
    if (type(val) == 'number') return true
    if (type(val) != 'string') return false
    try {
        return type(mathnum(val)(units)) == 'number'
    } catch (err) {
        return false
    }
}

const is_type = (val, _type, units) => _type == 'number' ? is_num(val)(units) : type(val) == _type

const sane = exports.sane = (val, name, _type) => units => {
    assert(is_type(val, _type, units), `Field "${name}" should be of type ${_type}!`)
    if (_type == 'number') return mathnum(val)(units)
    return val
}

// custom units and variables can also be flags, so ternaries can switch on them
exports.num_or_flag = (val, name) => units => {
    let res = val
    if (type(val) == 'string') {
        try {
            res = mathnum(val)(units)
        } catch (err) {
            res = undefined
        }
    }
    assert(['number', 'boolean'].includes(type(res)), `Field "${name}" should be of type number or boolean!`)
    return res
}

const unexpected = exports.unexpected = (obj, name, expected) => {
    const sane_obj = sane(obj, name, 'object')()
    for (const key of Object.keys(sane_obj)) {
        assert(expected.includes(key), `Unexpected key "${key}" within field "${name}"!`)
    }
}

const _in = exports.in = (raw, name, arr) => {
    assert(arr.includes(raw), `Field "${name}" should be one of [${arr.join(', ')}]!`)
    return raw
}

const arr = exports.arr = (raw, name, length, _type, _default) => units => {
    assert(type(raw) == 'array', `Field "${name}" should be an array!`)
    assert(length == 0 || raw.length == length, `Field "${name}" should be an array of length ${length}!`)
    raw = raw.map(val => val === undefined ? _default : val)
    raw.map(val => assert(is_type(val, _type, units), `Field "${name}" should contain ${_type}s!`))
    if (_type == 'number') {
        raw = raw.map(val => mathnum(val)(units))
    }
    return raw
}

const numarr = exports.numarr = (raw, name, length) => units => arr(raw, name, length, 'number', 0)(units)
const strarr = exports.strarr = (raw, name) => arr(raw, name, 0, 'string', '')()

const xy = exports.xy = (raw, name) => units => numarr(raw, name, 2)(units)

const wh = exports.wh = (raw, name) => units => {
    if (!Array.isArray(raw)) raw = [raw, raw]
    return xy(raw, name)(units)
}

exports.trbl = (raw, name, _default=0) => units => {
    if (!Array.isArray(raw)) raw = [raw, raw, raw, raw]
    if (raw.length == 2) raw = [raw[1], raw[0], raw[1], raw[0]]
    return arr(raw, name, 4, 'number', _default)(units)
}

exports.asym = (raw, name) => {
    // allow different aliases
    const source_aliases = ['source', 'origin', 'base', 'primary', 'left']
    const clone_aliases = ['clone', 'image', 'derived', 'secondary', 'right']
    _in(raw, name, ['both'].concat(source_aliases, clone_aliases))
    // return aliases to canonical names
    if (source_aliases.includes(raw)) return 'source'
    if (clone_aliases.includes(raw)) return 'clone'
    return raw
}
