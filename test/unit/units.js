const u = require('../../src/units')
const public = key => !key.startsWith('$')

describe('Units', function() {

    it('defaults', function() {
        // check that an empty config has the default units (and nothing more)
        const def1 = u.parse({})
        Object.keys(def1).filter(public).length.should.equal(4)
        def1.U.should.equal(19.05)
        def1.u.should.equal(19)
        def1.cx.should.equal(18)
        def1.cy.should.equal(17)
        // check that an empty config has the default units (and nothing more)
        const def2 = u.parse()
        Object.keys(def2).filter(public).length.should.equal(4)
        def2.U.should.equal(19.05)
        def2.u.should.equal(19)
        def2.cx.should.equal(18)
        def2.cy.should.equal(17)
    })

    it('units', function() {
        // check that units can contain formulas, and reference each other
        const res = u.parse({
            units: {
                a: 'cx / 2',
                b: 'a + 1'
            }
        })
        Object.keys(res).filter(public).length.should.equal(6)
        res.a.should.equal(9)
        res.b.should.equal(10)
        // also check that order matters, which it should
        u.parse.bind(this, {
            units: {
                a: 'b + 1',
                b: 'cx / 2'
            }
        }).should.throw('Field "units.a" should be of type number or boolean!')
        // overriding a default unit updates the dependent defaults in place
        const custom_u = u.parse({
            units: {
                u: 18
            }
        })
        custom_u.u.should.equal(18)
        custom_u.$default_spread.should.equal(18)
        custom_u.$default_height.should.equal(17)
        custom_u.$default_width.should.equal(17)
        custom_u.$default_padding.should.equal(18)
    })

    it('variables', function() {
        // check that variables work, and can override units
        const res = u.parse({
            units: {
                a: 'cx / 2',
            },
            variables: {
                a: 'U + 1'
            }
        })
        Object.keys(res).filter(public).length.should.equal(5)
        res.a.should.equal(20.05)
        // overriding a default unit from variables updates the dependent defaults too
        const custom_u = u.parse({
            variables: {
                u: 18
            }
        })
        custom_u.u.should.equal(18)
        custom_u.$default_spread.should.equal(18)
        custom_u.$default_height.should.equal(17)
    })

    it('flags', function() {
        // custom units can be boolean flags, written as literals or computed
        const res = u.parse({
            units: {
                choc: true,
                tall: false,
                literal: 'true',
                big: 'u > 18',
                mixed: 'choc and not tall',
                unused: false,
                spacing: 'choc ? 18 : 19',
                height: 'tall ? cy : cy - 1',
                doubled: 'choc * 2'
            }
        })
        res.choc.should.be.true
        res.tall.should.be.false
        res.literal.should.be.true
        res.big.should.be.true
        res.mixed.should.be.true
        res.unused.should.be.false
        res.spacing.should.equal(18)
        res.height.should.equal(16)
        res.doubled.should.equal(2)
        // a flag in variables overrides the units one, and ternaries follow it
        const flipped = u.parse({
            units: {
                choc: true,
                spacing: 'choc ? 18 : 19'
            },
            variables: {
                choc: false
            }
        })
        flipped.choc.should.be.false
        flipped.spacing.should.equal(19)
        // predefined units stay numeric, even when written as flags
        for (const section of ['units', 'variables']) {
            for (const key of ['u', '$default_autobind']) {
                for (const val of [true, false, 'true', 'u > 18']) {
                    u.parse.bind(this, {
                        [section]: {
                            [key]: val
                        }
                    }).should.throw(`Field "${section}.${key}" should be of type number!`)
                }
            }
        }
        // predefined units are evaluated before custom ones, so they cannot switch on a flag
        u.parse.bind(this, {
            units: {
                choc: true,
                u: 'choc ? 18 : 19'
            }
        }).should.throw('Field "units.u" should be of type number!')
        u.parse.bind(this, {
            units: {
                choc: true,
                $default_spread: 'choc ? 18 : 19'
            }
        }).should.throw('Field "units.$default_spread" should be of type number!')
    })

    it('validation', function() {
        const bad_values = [
            ['to_edge', 'to_edge'],
            [10],
            [],
            {a: 1},
            '',
            '   ',
            '[10, 20]',
            '1 +',
            'nope',
            null,
            undefined,
            '$unset',
            '1 + 2i',
            '5 cm',
            'sin',
            '1; 2',
            'triangle_sss(1, 2, 3)'
        ]
        // every value that is neither a number nor a flag fails with its dotted field name
        for (const section of ['units', 'variables']) {
            for (const val of bad_values) {
                u.parse.bind(this, {
                    [section]: {
                        to_edge: 5,
                        bad: val
                    }
                }).should.throw(`Field "${section}.bad" should be of type number or boolean!`)
            }
            // overriding a default unit with null, undefined, or $unset also fails instead of being skipped
            for (const val of [null, undefined, '$unset']) {
                u.parse.bind(this, {
                    [section]: {
                        u: val
                    }
                }).should.throw(`Field "${section}.u" should be of type number!`)
            }
        }
        // an invalid override in variables blames variables, not units
        u.parse.bind(this, {
            units: {a: 10},
            variables: {a: [10]}
        }).should.throw('Field "variables.a" should be of type number or boolean!')
        u.parse.bind(this, {
            units: {a: 10},
            variables: {a: null}
        }).should.throw('Field "variables.a" should be of type number or boolean!')
        // empty section headers (null in YAML) still behave as empty objects
        u.parse({units: null, variables: null}).u.should.equal(19)
    })

    it('math errors', function() {
        // the reason for a failed expression follows the dotted field name
        for (const section of ['units', 'variables']) {
            const fails = (key, val, reason) => u.parse.bind(this, {
                [section]: {a: 5, [key]: val}
            }).should.throw(`Field "${section}.${key}" ${reason}`)
            // custom units can be numbers or flags
            fails('b', 'a + c', 'should be of type number or boolean! Undefined symbol c')
            fails('b', 'a +', 'should be of type number or boolean! Unexpected end of expression')
            fails('b', 'triangle_sss(1, 2, 3)', 'should be of type number or boolean! Sides in "triangle_sss" must form')
            // predefined units can only be numbers
            fails('u', 'U + c', 'should be of type number! Undefined symbol c')
            fails('u', 'triangle_asa(90, 10, 90)', 'should be of type number! Angles in "triangle_asa" must form')
        }
    })

    it('assignments', function() {
        for (const section of ['units', 'variables']) {
            // an assignment only sets the entry it's written in
            const counter = u.parse({[section]: {n: 3, x: 'n = n + 1', y: 'n'}})
            counter.n.should.equal(3)
            counter.x.should.equal(4)
            counter.y.should.equal(3)
            // so it can't redefine a constant either
            const constant = u.parse({[section]: {x: 'pi = 4', y: '2 * pi'}})
            constant.x.should.equal(4)
            constant.y.should.be.closeTo(2 * Math.PI, 1e-12)
            constant.should.not.have.property('pi')
            // or define a name for later entries
            u.parse.bind(this, {
                [section]: {x: 'tmp = 4', y: '2 * tmp'}
            }).should.throw(`Field "${section}.y" should be of type number or boolean! Undefined symbol tmp`)
            // the same goes for predefined units
            const predefined = u.parse({[section]: {u: 'U = U + 1', x: 'U'}})
            predefined.u.should.equal(20.05)
            predefined.U.should.equal(19.05)
            predefined.x.should.equal(19.05)
        }
    })

    it('mathjs constants', function() {
        const constants = [
            'e', 'E', 'pi', 'PI', 'phi', 'tau', 'i',
            'LN2', 'LN10', 'LOG2E', 'LOG10E', 'SQRT1_2', 'SQRT2',
            'Infinity', 'NaN',
            'efimovFactor', 'fineStructure', 'sackurTetrode', 'weakMixingAngle'
        ]
        // every built-in constant is reserved under both units and variables
        for (const section of ['units', 'variables']) {
            for (const key of constants) {
                u.parse.bind(this, {
                    [section]: {
                        [key]: 10
                    }
                }).should.throw(`Field "${section}.${key}" cannot redefine mathjs constant "${key}"!`)
            }
        }
        // so are the keywords that mathjs parses specially or never reads from the scope
        for (const section of ['units', 'variables']) {
            for (const key of ['true', 'false', 'null', 'undefined', 'end']) {
                u.parse.bind(this, {
                    [section]: {
                        [key]: 10
                    }
                }).should.throw(`Field "${section}.${key}" cannot redefine mathjs constant "${key}"!`)
            }
        }
        // `end` fails with the reserved name error, not a raw mathjs error
        u.parse.bind(this, {
            units: {end: 5, k: 1}
        }).should.throw('Field "units.end" cannot redefine mathjs constant "end"!')
        // overriding a constant in both sections blames variables
        u.parse.bind(this, {
            units: {pi: 4},
            variables: {pi: 4}
        }).should.throw('Field "variables.pi" cannot redefine mathjs constant "pi"!')
        // the reserved name is reported before the value is checked
        u.parse.bind(this, {
            units: {e: 'nope'}
        }).should.throw('Field "units.e" cannot redefine mathjs constant "e"!')
        // unit symbols, function names, ordinary names and prototype keys are still allowed
        const res = u.parse({
            units: {
                b: 1,
                h: 2,
                m: 3,
                s: 4,
                size: 5,
                row: 6,
                edge: 7,
                toString: 8
            }
        })
        res.b.should.equal(1)
        res.h.should.equal(2)
        res.m.should.equal(3)
        res.s.should.equal(4)
        res.size.should.equal(5)
        res.row.should.equal(6)
        res.edge.should.equal(7)
        res.toString.should.equal(8)
        // formulas keep using the real constants
        const formulas = u.parse({
            units: {
                e_squared: 'e ^ 2'
            },
            variables: {
                circumference: '2 * pi * 10'
            }
        })
        formulas.e_squared.should.be.closeTo(Math.E ** 2, 1e-12)
        formulas.circumference.should.be.closeTo(20 * Math.PI, 1e-12)
    })

})
