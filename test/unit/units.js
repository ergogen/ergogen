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
        }).should.throw('Field "units.a" should be of type number!')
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

    it('validation', function() {
        const bad_values = [
            ['to_edge', 'to_edge'],
            [10],
            [],
            {a: 1},
            '',
            '   ',
            true,
            false,
            'true',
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
        // every non-numeric value under units or variables fails with its dotted field name
        for (const section of ['units', 'variables']) {
            for (const val of bad_values) {
                u.parse.bind(this, {
                    [section]: {
                        to_edge: 5,
                        bad: val
                    }
                }).should.throw(`Field "${section}.bad" should be of type number!`)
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
        }).should.throw('Field "variables.a" should be of type number!')
        u.parse.bind(this, {
            units: {a: 10},
            variables: {a: null}
        }).should.throw('Field "variables.a" should be of type number!')
        // empty section headers (null in YAML) still behave as empty objects
        u.parse({units: null, variables: null}).u.should.equal(19)
    })

})
