const m = require('makerjs')
const yaml = require('js-yaml')
const ergogen = require('../../src/ergogen')
const footprints = require('../../src/footprints')
const {fixture} = require('../helpers/fixture')

// fixtures
const minimal = fixture('minimal.yaml')
const medium = fixture('medium.yaml')
const big = fixture('big.yaml')
const minimal_kle = fixture('minimal_kle.json')
const atreus_kle = fixture('atreus_kle.json')

describe('Interface', function() {

    this.timeout(120000)
    this.slow(120000)

    it('debug', async function() {
        // to check whether the output has "private" exports
        const underscore = obj => {
            for (const val of Object.values(obj)) {
                for (const key of Object.keys(val)) {
                    if (key.startsWith('_')) return true
                }
            }
            return false
        }
        underscore(await ergogen.process(minimal)).should.be.false
        underscore(await ergogen.process(big, {debug: false})).should.be.false
        underscore(await ergogen.process(big, {debug: true})).should.be.true
    })

    it('formats', async function() {
        const logger = msg => {
            if (msg.startsWith('Interpreting format:')) {
                throw msg.split(':')[1].trim()
            }
        }
        return Promise.all([
            ergogen.process(minimal, {debug: true}, logger).should.be.rejectedWith('OBJ'),
            ergogen.process(yaml.dump(minimal), {debug: true}, logger).should.be.rejectedWith('YAML'),
            ergogen.process(`
                //:
                return {points: {}}
            `, {debug: true}, logger).should.be.rejectedWith('JS'),
            ergogen.process(`
                //:
                return 'not an object';
            `, {debug: true}, logger).should.be.rejectedWith('not valid'),
            ergogen.process(minimal_kle, {debug: true}, logger).should.be.rejectedWith('KLE'),
            ergogen.process(atreus_kle, {debug: true}, logger).should.be.rejectedWith('KLE'),
            ergogen.process('not an object', {debug: true}, logger).should.be.rejectedWith('object'),
            ergogen.process({}, {debug: true}, logger).should.be.rejectedWith('empty'),
            ergogen.process({not_points: {}}, {debug: true}, () => {}).should.be.rejectedWith('points clause'),
            ergogen.process({points: {zones: {}}}, {debug: true}, () => {}).should.be.rejectedWith('any points')
        ])
    })

    it('preprocessor', async function() {
        return Promise.all([
            // unnesting
            ergogen.process({'points.zones.matrix': {}}).should.eventually.have.deep.property('canonical', {
                points: {zones: {matrix: {}}}
            }),
            // inheritance
            ergogen.process({
                'points.zones.parent.key.a': 1,
                'points.zones.child': {
                    '$extends': 'points.zones.parent',
                    'key.b': 2
                }
            }).should.eventually.have.deep.nested.property('canonical.points.zones.child.key', {
                a: 1,
                b: 2
            }),
            // parameterization
            ergogen.process({
                'points.zones.matrix.key': {
                    a: 'PAR',
                    $params: ['PAR'],
                    $args: [1]
                }
            }).should.eventually.have.deep.nested.property('canonical.points.zones.matrix.key', {
                a: '1'
            }),
            // skipped and unused list items are omitted rather than duplicated or left undefined
            (async () => {
                const mx = {what: 'mx', params: {from: 'A', to: 'B'}}
                const skipped = {what: 'diode', params: {from: 'B', to: 'C'}, $skip: true}
                const unused = {what: 'diode', params: {from: 'P', to: 'C'}, $params: ['P']}
                for (const footprints of [
                    [mx, skipped],
                    [skipped, mx],
                    [unused, mx, skipped]
                ]) {
                    const res = await ergogen.process({
                        'points.zones.matrix': {},
                        pcbs: {main: {footprints}}
                    }, {debug: true})
                    res.canonical.pcbs.main.footprints.should.deep.equal([mx])
                    res.pcbs.main.should.include('(fp_text reference "S1"')
                    res.pcbs.main.should.not.include('(fp_text reference "S2"')
                    res.pcbs.main.should.not.include('(fp_text reference "D1"')
                }
            })(),
            // undefined shift slots in js configs keep their positions through unnest
            (async () => {
                const res = await ergogen.process({
                    points: {
                        zones: {
                            a: {anchor: {shift: [undefined, 20]}},
                            b: {anchor: {shift: [10, undefined]}}
                        }
                    }
                })
                res.points.a.x.should.equal(0)
                res.points.a.y.should.equal(20)
                res.points.b.x.should.equal(10)
                res.points.b.y.should.equal(0)
            })()
        ])
    })
    
    it('nested inheritance', async function() {
        // the zone's key extends its own template, unsetting the padding,
        // instead of keeping the key fields the zone template already set
        const result = await ergogen.process({
            'shared.wide': {spread: 30, padding: 25, tag: 'wide'},
            'shared.zone': {
                key: {spread: 19, tag: 'zone'},
                columns: {a: {}, b: {}},
                rows: {bottom: {}, top: {}}
            },
            'points.zones.matrix': {
                $extends: 'shared.zone',
                key: {$extends: 'shared.wide', padding: '$unset'}
            }
        }, {debug: true})
        result.canonical.points.zones.matrix.key.should.deep.equal({spread: 30, tag: 'wide'})
        const layout = Object.entries(result.points).map(([name, point]) => [name, point.x, point.y])
        layout.should.deep.equal([
            ['matrix_a_bottom', 0, 0],
            ['matrix_a_top', 0, 19],
            ['matrix_b_bottom', 30, 0],
            ['matrix_b_top', 30, 19]
        ])
        for (const point of Object.values(result.points)) {
            point.meta.spread.should.equal(30)
            point.meta.padding.should.equal(19)
            point.meta.tag.should.equal('wide')
        }

        // the same holds for the parts of array-form outlines
        const outlines = await ergogen.process({
            wide_part: {what: 'rectangle', where: true, size: 20, corner: 4},
            base_outlines: {panel: [{what: 'rectangle', where: true, size: 10}]},
            points: {zones: {matrix: {}}},
            outlines: {$extends: 'base_outlines', panel: [{$extends: 'wide_part', corner: '$unset'}]}
        }, {debug: true})
        outlines.canonical.outlines.panel.should.deep.equal([{what: 'rectangle', where: true, size: 20}])
        const panel = outlines.outlines.panel.yaml
        m.measure.modelExtents(panel).should.deep.include({low: [-10, -10], high: [10, 10]})
        let arcs = 0
        m.model.walk(panel, {onPath: walked => { if (walked.pathContext.type == 'arc') arcs++ }})
        arcs.should.equal(0)

        // $unset array slots survive nested inheritance into anchor shift defaults
        const anchor_unset = await ergogen.process({
            templates: {
                base: {shift: [10, 20]},
                unset_y: {$extends: 'templates.base', shift: [null, '$unset']}
            },
            points: {
                zones: {
                    matrix: {
                        anchor: {$extends: 'templates.unset_y', rotate: 15}
                    }
                }
            }
        }, {debug: true})
        anchor_unset.points.matrix.x.should.equal(10)
        anchor_unset.points.matrix.y.should.equal(0)
        anchor_unset.points.matrix.r.should.equal(15)
    })

    it('reserved keys', async function() {
        const reserved = (config, field, key) => ergogen.process(config).should.be.rejectedWith(
            `Reserved key "${key}" within field "${field}"`
        )
        const structure = 'this block is already a key-level config; move its fields up one level!'
        const metadata = 'it is reserved for engine-managed point metadata!'
        const zone = {'points.zones.matrix': {}}
        return Promise.all([
            // every reserved name, with a reason fitting the name
            ergogen.process({...zone, 'points.key.key': {}}).should.be.rejectedWith(
                `Reserved key "key" within field "points.key": ${structure}`
            ),
            reserved({...zone, 'points.key.zones': {}}, 'points.key', 'zones'),
            reserved({...zone, 'points.key.columns': {}}, 'points.key', 'columns'),
            reserved({...zone, 'points.key.rows': {}}, 'points.key', 'rows'),
            ergogen.process({...zone, 'points.key.zone': 'z'}).should.be.rejectedWith(
                `Reserved key "zone" within field "points.key": ${metadata}`
            ),
            reserved({...zone, 'points.key.col': 'c'}, 'points.key', 'col'),
            reserved({...zone, 'points.key.row': 'r'}, 'points.key', 'row'),
            // every key-level site, with dotted unnesting
            reserved({'points.zones.matrix.key.rows': {}}, 'points.zones.matrix.key', 'rows'),
            reserved({'points.zones.matrix.columns.c.key.columns': {}}, 'points.zones.matrix.columns.c.key', 'columns'),
            reserved({'points.zones.matrix.rows.r.key.width': 30}, 'points.zones.matrix.rows.r', 'key'),
            reserved({'points.zones.matrix.columns.c.rows.r.col': 'c'}, 'points.zones.matrix.columns.c.rows.r', 'col'),
            // immediate mirror overrides can't restructure, even without an active mirror
            reserved({...zone, 'points.key.mirror.key': {}}, 'points.key.mirror', 'key'),
            reserved({'points.zones.matrix.key.mirror.zones': {}}, 'points.zones.matrix.key.mirror', 'zones'),
            reserved({'points.zones.matrix.columns.c.key.mirror.columns': {}}, 'points.zones.matrix.columns.c.key.mirror', 'columns'),
            reserved({'points.zones.matrix.rows.r.mirror.rows': {}}, 'points.zones.matrix.rows.r.mirror', 'rows'),
            reserved({'points.zones.matrix.columns.c.rows.r.mirror.key': {}}, 'points.zones.matrix.columns.c.rows.r.mirror', 'key'),
            // inherited declarations are reported where they are used
            reserved({
                'shared.row.key.width': 30,
                'points.zones.matrix.rows.r.$extends': 'shared.row'
            }, 'points.zones.matrix.rows.r', 'key'),
            // an unset only resolves away through inheritance, otherwise the field survives
            reserved({'points.zones.matrix.rows.r.key': '$unset'}, 'points.zones.matrix.rows.r', 'key'),
            // later merge levels (or skipping the keys) can't rescue a surviving declaration
            reserved({
                'points.zones.matrix.key.skip': true,
                'points.zones.matrix.rows.r.key.width': 30,
                'points.zones.matrix.columns.c.rows.r': '$unset'
            }, 'points.zones.matrix.rows.r', 'key'),
            // inheriting and unsetting in the same object is fine
            ergogen.process({
                'shared.row': {key: {width: 30}, height: 20},
                'points.zones.matrix.rows.r': {$extends: 'shared.row', key: '$unset'}
            }).should.eventually.have.nested.property('points.matrix_default_r.meta.height', 20)
        ])
    })

    it('unreserved metadata', async function() {
        const names = result => Object.keys(result.points)

        // column-level row unsets still work, without new row type checks
        names(await ergogen.process({'points.zones.matrix': {
            rows: {a: {}, b: {}},
            columns: {c: {rows: {a: '$unset'}}, d: {}}
        }})).should.deep.equal(['matrix_c_b', 'matrix_d_a', 'matrix_d_b'])
        names(await ergogen.process({'points.zones.matrix': {
            rows: {gone: 123, keep: {}},
            columns: {single: {rows: {gone: '$unset'}}}
        }})).should.deep.equal(['matrix_single_keep'])

        // nested custom metadata isn't inspected, and prototype names aren't reserved
        const custom = (await ergogen.process({
            'points.zones.matrix': {},
            'points.key': {custom: {key: 1, rows: 2, col: 3}, toString: 'ts', constructor: 'ctor'}
        })).points.matrix.meta
        custom.custom.should.deep.equal({key: 1, rows: 2, col: 3})
        custom.toString.should.equal('ts')
        custom.constructor.should.equal('ctor')

        // allowed metadata can be consumed by templates and filters
        const consumed = await ergogen.process({
            'points.zones.matrix.columns': {
                one: {key: {'anchor.pin': 'P1'}},
                two: {key: {'anchor.pin': 'P2'}}
            },
            'points.key': {'extra.net': 'GND', label: '{{anchor.pin}}_{{extra.net}}'},
            'outlines.pins.main': {what: 'rectangle', where: 'meta.anchor.pin ~ P1', size: 4}
        }, {debug: true})
        consumed.points.matrix_one.meta.label.should.equal('P1_GND')
        consumed.points.matrix_two.meta.label.should.equal('P2_GND')
        const lines = consumed.outlines.pins.dxf.split('\n').filter(line => line.trim() == 'LINE')
        lines.length.should.equal(4) // a single rectangle, around the P1 key only

        // mirror overrides keep their null/false/$unset semantics, and can relabel rows
        const mirrored = (await ergogen.process({
            'points.mirror': 100,
            'points.key.mirror.width': 30,
            'points.zones.matrix.columns.c': {},
            'points.zones.matrix.rows': {
                inherit: {mirror: null},
                cleared: {mirror: false},
                unset: {mirror: '$unset'},
                relabel: {mirror: {row: 'P1', mirror: {key: 'inner'}}}
            }
        })).points
        mirrored.mirror_matrix_c_inherit.meta.width.should.equal(30)
        mirrored.mirror_matrix_c_cleared.meta.width.should.equal(18)
        mirrored.mirror_matrix_c_unset.meta.width.should.equal(18)
        mirrored.mirror_matrix_c_relabel.meta.row.should.equal('P1')
        mirrored.matrix_c_relabel.meta.mirror.mirror.should.deep.equal({key: 'inner'})
    })

    it('mirror axes', async function() {
        // every way to give a mirror axis, where a point at x=10 is mirrored to 2 * axis - 10
        const axes = {
            // zone axis omitted, so the global axis (a math expression) applies
            global: [undefined, 66],
            zero: [0, -10],
            literal: [30, 50],
            quoted: ['37', 64],
            unit: ['u', 28],
            expression: ['u * 2 + 1', 68],
            // an anchor object: 2 * (19 + 4 / 2) - 10
            anchored: [{shift: ['u', 0], distance: 'u - 15'}, 32],
            // anchor forms without distance: object, point name, and list of steps
            plain: [{ref: 'mirror_literal'}, 90],
            named: ['mirror_literal', 90],
            listed: [[{ref: 'literal'}, {shift: [35, 0]}], 80]
        }
        const zones = Object.fromEntries(Object.entries(axes).map(([name, [mirror]], index) => [name, {anchor: {shift: [10, 20 * index]}, mirror}]))
        const coords = result => Object.fromEntries(Object.entries(result.points).map(([name, point]) => [name, [point.x, point.y]]))
        const actual = coords(await ergogen.process({units: {u: 19}, points: {mirror: 'u * 2', zones}}))
        // each zone has a single point and its mirror image, at the same height
        const expected = {}
        for (const [index, [name, [, x]]] of Object.entries(axes).entries()) {
            expected[name] = [10, 20 * index]
            expected[`mirror_${name}`] = [x, 20 * index]
        }
        actual.should.deep.equal(expected)

        // point-name and list anchors work on both points.mirror and a zone's own mirror
        const two_cols = {pinky: {}, ring: {}}
        const at_ring = {
            matrix_pinky: [0, 0],
            matrix_ring: [19, 0],
            mirror_matrix_pinky: [38, 0],
            mirror_matrix_ring: [19, 0]
        }
        const shifted_ring = {
            matrix_pinky: [0, 0],
            matrix_ring: [19, 0],
            mirror_matrix_pinky: [78, 0],
            mirror_matrix_ring: [59, 0]
        }
        coords(await ergogen.process({
            points: {zones: {matrix: {columns: two_cols}}, mirror: 'matrix_ring'}
        })).should.deep.equal(at_ring)
        coords(await ergogen.process({
            points: {zones: {matrix: {columns: two_cols}}, mirror: [{ref: 'matrix_ring'}, {shift: [20, 0]}]}
        })).should.deep.equal(shifted_ring)
        coords(await ergogen.process({
            points: {zones: {matrix: {columns: two_cols, mirror: 'matrix_ring'}}}
        })).should.deep.equal(at_ring)
        coords(await ergogen.process({
            points: {zones: {matrix: {columns: two_cols, mirror: ['matrix_ring', {shift: [20, 0]}]}}}
        })).should.deep.equal(shifted_ring)

        // a point name wins over a variable or a number, unless written as a literal number or an expression
        const named = name => ({zones: {matrix: {columns: {pinky: {}, ring: {key: {name}}}}}})
        const axis = async mirror => coords(await ergogen.process({
            variables: {axis: 50},
            points: {...named('axis'), mirror}
        })).mirror_matrix_pinky
        const forty = async mirror => coords(await ergogen.process({
            points: {...named('40'), mirror}
        })).mirror_matrix_pinky
        const pinkies = await Promise.all([
            axis('axis'), axis({ref: 'axis'}), axis('+axis'), forty('40'), forty(40)
        ])
        // mirrored across x = 19 by the point, and across x = 50 or x = 40 by the number
        pinkies.should.deep.equal([[38, 0], [38, 0], [100, 0], [38, 0], [80, 0]])

        // unknown point references and non-anchor types fail with the mirror breadcrumb
        await Promise.all([
            ergogen.process({'points.zones.matrix': {}, 'points.mirror': 'toString'})
                .should.be.rejectedWith('Unknown point reference "toString" in anchor "points.mirror"!'),
            ergogen.process({'points.zones.matrix': {}, 'points.mirror': 'missing'})
                .should.be.rejectedWith('Unknown point reference "missing" in anchor "points.mirror"!'),
            ergogen.process({'points.zones.matrix': {mirror: 'missing'}})
                .should.be.rejectedWith('Unknown point reference "missing" in anchor "points.zones.matrix.mirror"!'),
            ergogen.process({'points.zones.matrix': {}, 'points.mirror': true})
                .should.be.rejectedWith('Field "points.mirror" should be of type object!'),
            ergogen.process({'points.zones.matrix': {}, 'points.mirror': null})
                .should.be.rejectedWith('Field "points.mirror" should be of type object!'),
            ergogen.process({'points.zones.matrix': {mirror: true}})
                .should.be.rejectedWith('Field "points.zones.matrix.mirror" should be of type object!'),
            ergogen.process({'points.zones.matrix': {mirror: null}})
                .should.be.rejectedWith('Field "points.zones.matrix.mirror" should be of type object!')
        ])
    })

    it('mirror overrides', async function() {
        const mirrored = {'points.mirror': 100, 'points.zones.matrix.columns.c': {}}
        const invalid = (config, field, _type) => ergogen.process({...mirrored, ...config}).should.be.rejectedWith(
            `Field "${field}" should be of type ${_type}!`
        )

        await Promise.all([
            // the override itself has to be an object (or one of the clearing forms)
            invalid({'points.key.mirror': 'oops'}, 'matrix_c.mirror', 'object'),
            invalid({'points.key.mirror': 5}, 'matrix_c.mirror', 'object'),
            invalid({'points.key.mirror': true}, 'matrix_c.mirror', 'object'),
            invalid({'points.key.mirror': [{width: 30}]}, 'matrix_c.mirror', 'object'),
            // checked on the merged key, so the breadcrumb names the affected key
            invalid({'points.zones.matrix.rows.r.mirror': 'oops'}, 'matrix_c_r.mirror', 'object'),
            // zone and column references can be relabeled, but not replaced
            invalid({'points.key.mirror.zone': 'z'}, 'matrix_c.mirror.zone', 'object'),
            invalid({'points.key.mirror.zone': '$unset'}, 'matrix_c.mirror.zone', 'object'),
            invalid({'points.key.mirror.zone.columns': '$unset'}, 'matrix_c.mirror.zone.columns', 'object'),
            invalid({'points.key.mirror.col': 'c'}, 'matrix_c.mirror.col', 'object'),
            // zone-level mirroring goes through the same checks
            ergogen.process({
                'points.zones.matrix': {mirror: 100, columns: {c: {}}},
                'points.key.mirror.zone': 'z'
            }).should.be.rejectedWith('Field "matrix_c.mirror.zone" should be of type object!')
        ])

        // without an active mirror, or for source-only keys, the override stays inert metadata
        const inert = (await ergogen.process({'points.zones.matrix': {}, 'points.key.mirror': 'oops'})).points
        inert.matrix.meta.mirror.should.equal('oops')
        const source = (await ergogen.process({
            ...mirrored, 'points.key': {asym: 'source', mirror: {zone: 'z'}}
        })).points
        Object.keys(source).should.deep.equal(['matrix_c'])

        // a later level can clear an invalid override before it's used
        const cleared = (await ergogen.process({
            ...mirrored,
            'points.key.mirror': {zone: 'z', col: 'c', width: 30},
            'points.zones.matrix.rows': {
                unset: {mirror: {zone: '$unset', col: '$unset'}},
                cleared: {mirror: false},
                replaced: {mirror: {zone: {name: 'thumb'}, col: {name: 'outer'}}}
            }
        })).points
        cleared.mirror_matrix_c_unset.meta.width.should.equal(30)
        cleared.mirror_matrix_c_unset.meta.zone.name.should.equal('matrix')
        cleared.mirror_matrix_c_unset.meta.col.name.should.equal('c')
        cleared.mirror_matrix_c_cleared.meta.width.should.equal(18)
        cleared.mirror_matrix_c_replaced.meta.zone.name.should.equal('thumb')
        cleared.mirror_matrix_c_replaced.meta.col.name.should.equal('outer')

        // valid relabels keep the rest of the shared structure, and nested metadata isn't inspected
        const relabeled = (await ergogen.process({
            ...mirrored,
            'points.zones.matrix.columns.d': {},
            'points.key.mirror': {
                zone: {name: 'thumb', label: 5},
                col: {name: 'outer'},
                row: 7,
                custom: 'anything',
                mirror: 'inert'
            }
        })).points
        const relabeled_meta = relabeled.mirror_matrix_c.meta
        relabeled_meta.zone.name.should.equal('thumb')
        relabeled_meta.zone.label.should.equal(5)
        Object.keys(relabeled_meta.zone.columns).should.deep.equal(['c', 'd'])
        relabeled_meta.col.name.should.equal('outer')
        relabeled_meta.row.should.equal(7)
        relabeled_meta.custom.should.equal('anything')
        // the source keys keep their own zone and column
        relabeled.matrix_c.meta.mirror.mirror.should.equal('inert')
        relabeled.matrix_c.meta.zone.name.should.equal('matrix')
        relabeled.matrix_c.meta.col.name.should.equal('c')

        // names that read as numbers or math constants stay plain names, with global or zone mirroring
        const numeric = (await ergogen.process({
            'points.mirror': 100,
            'points.zones': {
                1: {columns: {1: {}, e: {}}},
                e: {mirror: 50, columns: {pi: {}}}
            }
        })).points
        Object.keys(numeric).should.have.members(['1_1', '1_e', 'e_pi', 'mirror_e_pi', 'mirror_1_1', 'mirror_1_e'])
        numeric.mirror_1_1.meta.zone.name.should.equal('1')
        numeric.mirror_1_e.meta.col.name.should.equal('e')
        numeric.mirror_e_pi.meta.zone.name.should.equal('e')
        numeric.mirror_e_pi.meta.col.name.should.equal('pi')

        // and so do numeric relabels
        const renumbered = (await ergogen.process({
            ...mirrored, 'points.key.mirror': {zone: {name: 5}, col: {name: 7}}
        })).points
        renumbered.mirror_matrix_c.meta.zone.name.should.equal(5)
        renumbered.mirror_matrix_c.meta.col.name.should.equal(7)
    })

    it('engine', async function() {
        // pinned by test/helpers/version.js
        ergogen.version.should.equal('1.2.3')
        const engine = val => ergogen.process({'meta.engine': val})
        // no "points clause" means we're over the engine check, so it "succeeded"
        const accepted = val => engine(val).should.be.rejectedWith('points clause')
        const rejected = val => engine(val).should.be.rejectedWith('satisfy')
        const mistyped = val => engine(val).should.be.rejectedWith('Field "config.meta.engine" should be of type string!')
        return Promise.all([
            engine('invalid').should.be.rejectedWith('Invalid'),
            // same version, or an older minor or patch
            accepted('1.2.3'),
            accepted('v1.2.3-develop'),
            accepted('1.2.0'),
            accepted('1.1.9'),
            accepted('1'),
            accepted('1.2'),
            // unquoted yaml values that aren't strings
            mistyped(1.2),
            mistyped(1),
            mistyped(true),
            mistyped([1, 2]),
            mistyped({major: 1}),
            mistyped(0),
            mistyped(false),
            mistyped(NaN),
            // unset values skip the check
            accepted(null),
            accepted(''),
            // newer minor or patch
            rejected('1.2.4'),
            rejected('1.3.0'),
            // different major
            rejected('0.1.2'),
            rejected('2.0.0')
        ])
    })

    it('pcb nets', async function() {
        const net = params => ergogen.process({
            'points.zones.matrix': {},
            'pcbs.main.footprints': [{what: 'diode', where: true, params}]
        })
        const mistyped = val => net({from: val, to: 'row'})
            .should.be.rejectedWith('Field "pcbs.main.footprints.0.params.from" should be of type string!')
        await Promise.all([
            mistyped(1),
            mistyped(true),
            mistyped([1]),
            mistyped({}),
            mistyped(null),
            net({to: 'row'}).should.be.rejectedWith('Field "pcbs.main.footprints.0.params.from" should be of type string!')
        ])
        // math constants and Object.prototype names also register as ordinary nets
        const pcb = (await ergogen.process({
            'points.zones.matrix': {},
            'pcbs.main.footprints': [
                {what: 'diode', where: true, params: {from: 'e', to: 'pi'}},
                {what: 'diode', where: true, params: {from: 'toString', to: 'constructor'}},
                {what: 'diode', where: true, params: {from: 'hasOwnProperty', to: 'e'}}
            ]
        })).pcbs.main
        pcb.should.contain('(net 1 "e")')
        pcb.should.contain('(net 2 "pi")')
        pcb.should.contain('(net 3 "toString")')
        pcb.should.contain('(net 4 "constructor")')
        pcb.should.contain('(net 5 "hasOwnProperty")')
    })

    it('pcb param types', async function() {
        const footprint = (what, params, points={'points.zones.matrix': {}}) => ergogen.process({
            ...points,
            'pcbs.main.footprints': [{what, where: true, params}]
        })
        const mistyped = (what, params, param, type, points) => footprint(what, params, points)
            .should.be.rejectedWith(`Field "pcbs.main.footprints.0.params.${param}" should be of type ${type}!`)
        const pad = params => ({net: 'a', ...params})
        const mx = params => ({from: 'a', to: 'b', ...params})
        await Promise.all([
            // number params
            ...[true, false, null, [2, 3], {a: 1}].map(width => mistyped('pad', pad({width}), 'width', 'number')),
            // boolean params
            ...[null, [0], {}].map(reverse => mistyped('mx', mx({reverse}), 'reverse', 'boolean')),
            // string params
            ...[null, ['a'], {}].map(text => mistyped('pad', pad({text}), 'text', 'string')),
            // object and array params
            ...[[1], 5, null].map(start => mistyped('arrobj_test', {start}, 'start', 'object')),
            ...[{a: 1}, 5, null].map(end => mistyped('arrobj_test', {end}, 'end', 'array')),
            // mirror overrides
            mistyped('pad', pad({mirror: {width: true}}), 'width', 'number', {'points.zones.matrix': {}, 'points.mirror': 20})
        ])
        // matching values, numbers on boolean params, and scalars on string params still build
        ;(await footprint('pad', pad({width: 2, text: 5}))).pcbs.main.should.contain('(size 2 1)')
        for (const reverse of [1, 0, 2]) await footprint('mx', mx({reverse}))
        ;(await footprint('arrobj_test', {start: {x: 1, y: 2}, end: [[3, 4]]})).pcbs.main
            .should.contain('(fp_line (start 1 2) (end 3 4) (layer Dwgs.User) (width 0.05))')
        // defaults the config did not write are never checked
        try {
            ergogen.inject('footprint', 'unwritten_test', {
                params: {num: {type: 'number', value: undefined}},
                body: p => `(num ${p.num})`
            })
            ;(await footprint('unwritten_test', {})).pcbs.main.should.contain('(num undefined)')
        } finally {
            delete footprints.unwritten_test
        }
    })

    it('pcb params with non-finite numbers', async function() {
        const pad = params => ergogen.process(`
            units.gap: 0
            points.zones.matrix:
            points.mirror: 20
            pcbs.main.footprints:
              - what: pad
                where: true
                params: {net: a, ${params}}
        `)
        const nonfinite = [
            // expressions, with or without units
            '1/0', '-1/0', '0/0', 'u/gap', 'gap/gap',
            // numbers written directly
            '.inf', '-.inf', '.nan'
        ]
        const rejected = params => pad(params).should.be.rejectedWith(
            'Field "pcbs.main.footprints.0.params.width" should be a finite number!'
        )
        await Promise.all(nonfinite.flatMap(val => [
            rejected(`width: ${val}`),
            rejected(`mirror: {width: ${val}}`)
        ]))
        // finite numbers still build, whether written directly or as an expression
        const pcb = (await pad('width: 1/4, height: 0, mirror: {width: -2.5, height: u/2}')).pcbs.main
        pcb.should.contain('(size 0.25 0)')
        pcb.should.contain('(size -2.5 9.5)')
    })

    it('pcb params with inherited names', async function() {
        // a custom footprint can name its params like Object.prototype members
        try {
            ergogen.inject('footprint', 'inherited_params_test', {
                params: {toString: 'text', valueOf: 3, constructor: {type: 'net', value: 'GND'}},
                body: p => `(toString ${p.toString}) (valueOf ${p.valueOf}) (constructor ${p.constructor.name})`
            })
            const pcb = async params => (await ergogen.process({
                'points.zones.matrix': {},
                'pcbs.main.footprints': [{what: 'inherited_params_test', where: true, params}]
            })).pcbs.main
            // omitted params get their defaults
            ;(await pcb()).should.contain('(toString text) (valueOf 3) (constructor GND)')
            // given params get the config values
            ;(await pcb({toString: 'given', valueOf: 5, constructor: 'VCC'}))
                .should.contain('(toString given) (valueOf 5) (constructor VCC)')
        } finally {
            delete footprints.inherited_params_test
        }
    })

    it('pcb params with assignments', async function() {
        try {
            ergogen.inject('footprint', 'assignment_test', {
                params: {num: 'n = n + 1', flag: false},
                body: p => `(num ${p.num}) (flag ${p.flag})`
            })
            const res = await ergogen.process({
                units: {n: 0},
                'points.zones.matrix.rows': {bottom: {}, top: {}},
                'pcbs.main.footprints': [
                    {what: 'assignment_test', where: true, params: {flag: 'n = n + 1'}},
                    {what: 'assignment_test', where: true, params: {num: 'pi', flag: 'pi = 4'}}
                ]
            }, {debug: true})
            // an assignment in a default or a boolean param gives the same value at every point,
            // and a constant it assigns keeps its value for the next placement
            res.pcbs.main.match(/\(num \S+\) \(flag \S+\)/g).should.deep.equal([
                '(num 1) (flag true)',
                '(num 1) (flag true)',
                `(num ${Math.PI}) (flag false)`,
                `(num ${Math.PI}) (flag false)`
            ])
            res.units.n.should.equal(0)
            res.units.should.not.have.property('pi')
        } finally {
            delete footprints.assignment_test
        }
    })

    it('strings as written', async function() {
        // names that would evaluate as math still name outlines and cases
        const named = await ergogen.process({
            'points.zones.matrix': {},
            'outlines.e': [{what: 'rectangle', where: true, size: 10}],
            'outlines.copy': ['e'],
            'cases.e': [{name: 'e', extrude: 1}],
            'pcbs.main.outlines.edge': {outline: 'e', layer: '1'}
        })
        named.outlines.copy.dxf.should.equal(named.outlines.e.dxf)
        named.cases.e.jscad.should.contain('let e__part_0 = e_extrude_1_outline_fn()')
        named.pcbs.main.should.contain('(layer 1)')

        // joint names win over units of the same name
        const joints = joints => ergogen.process({
            'units.round': 5,
            'points.zones.matrix': {},
            'outlines.box': [{what: 'rectangle', where: true, size: 10}],
            'outlines.grown': [{what: 'outline', name: 'box', expand: 2, joints}]
        })
        const named_joints = (await joints('round')).outlines.grown.dxf
        named_joints.should.equal((await joints(0)).outlines.grown.dxf)
        named_joints.should.not.equal((await joints(1)).outlines.grown.dxf)

        // footprint params written as math are evaluated for number and boolean params only
        try {
            ergogen.inject('footprint', 'as_written_test', {
                params: {num: 0, flag: false, on: false, text: '', end: {type: 'anchor', value: {}}},
                body: p => `(num ${typeof p.num} ${p.num}) (flag ${typeof p.flag} ${p.flag}) (on ${typeof p.on} ${p.on}) (text ${p.text}) (end ${p.end.x})`
            })
            const params = (await ergogen.process({
                units: {choc: true},
                'points.zones': {matrix: {}, 1: {anchor: {shift: [5, 0]}}},
                'pcbs.main.footprints': [{what: 'as_written_test', where: 'matrix', params: {num: '1+2', flag: '0', on: 'choc', text: '1+2', end: '1'}}]
            })).pcbs.main
            params.should.contain('(num number 3) (flag boolean false) (on boolean true) (text 1+2) (end 5)')
        } finally {
            delete footprints.as_written_test
        }
    })

    it('units validation', async function() {
        const reject = (yml, field) => ergogen.process(`${yml}\npoints.zones.matrix:\n`).should.be.rejectedWith(
            `Field "${field}" should be of type number or boolean!`
        )
        await Promise.all([
            reject('units:\n  to_edge: 5\n  northeast: [to_edge, to_edge]', 'units.northeast'),
            reject('units:\n  obj: {a: 1}', 'units.obj'),
            reject('units:\n  bad: 1 +', 'units.bad'),
            reject('units:\n  missing: nope', 'units.missing'),
            reject('units:\n  single: [10]', 'units.single'),
            reject('units:\n  empty_list: []', 'units.empty_list'),
            reject('units:\n  blank: ""', 'units.blank'),
            reject('units:\n  empty:', 'units.empty'),
            reject('units:\n  matrix: "[10, 20]"', 'units.matrix'),
            reject('variables:\n  to_edge: 5\n  northeast: [to_edge, to_edge]', 'variables.northeast'),
            reject('variables:\n  single: [10]', 'variables.single')
        ])
        // $extends with $unset resolves in preprocessing before units are validated
        const inherited = await ergogen.process({
            shared: {units: {a: 10, b: [1, 2]}},
            units: {$extends: 'shared.units', b: '$unset', c: 'a + 5'},
            'points.zones.matrix': {}
        }, {debug: true})
        inherited.units.a.should.equal(10)
        inherited.units.c.should.equal(15)
        should.not.exist(inherited.units.b)
        // a flag is not a number, so number fields only take it through math
        const shifted = shift => ergogen.process({
            units: {choc: true},
            'points.zones.matrix.anchor.shift': shift
        }, {debug: true})
        await shifted(['choc', 0]).should.be.rejectedWith('should contain numbers!')
        const doubled = await shifted(['choc * 2', 0])
        doubled.points.matrix.x.should.equal(2)
    })

    it('empty cases and outlines', async function() {
        const config = cases => ({
            'points.zones.matrix': {},
            outlines: {
                small: [{what: 'circle', radius: 1}],
                big: [{what: 'circle', radius: 2}],
                nothing: [],
                blank: {},
                hidden: [{what: 'circle', radius: 3, $skip: true}],
                open: [{what: 'path', segments: [{type: 'line', points: [{shift: [0, 0]}, {shift: [5, 0]}]}]}]
            },
            cases
        })
        // a stand-in for a JSCAD solid that records how it was built
        const solid = name => ({
            name,
            getBounds: () => [{x: 0, y: 0}, {x: 0, y: 0}],
            union: other => solid(`(${name} + ${other.name})`),
            subtract: other => solid(`(${name} - ${other.name})`),
            intersect: other => solid(`(${name} ~ ${other.name})`)
        })
        const CAG = {circle: ({radius}) => ({extrude: () => solid(`r${radius}`)})}
        const keep = (_, part) => part
        // runs every generated script
        const run = async cases => {
            const results = await ergogen.process(config(cases))
            return Object.fromEntries(Object.entries(results.cases).map(([name, {jscad}]) => {
                const main = new Function('CAG', 'translate', 'rotate', `${jscad}\nreturn main`)(CAG, keep, keep)
                return [name, main().name]
            }))
        }
        const empties = {
            empty_list: [],
            empty_map: {},
            skipped_list: [{name: 'small', $skip: true}, {name: 'big', $skip: true}],
            skipped_map: {base: {name: 'small', $skip: true}}
        }

        // the stand-in follows each operation
        const operations = await run({
            add: ['small', 'big'],
            subtract: ['big', '-small'],
            intersect: ['big', '~small'],
            nested: ['subtract', '+add']
        })
        operations.should.deep.equal({
            add: '(r1 + r2)',
            subtract: '(r2 - r1)',
            intersect: '(r2 ~ r1)',
            nested: '((r2 - r1) + (r1 + r2))'
        })

        // no script without a solid
        const empty = await run(empties)
        empty.should.deep.equal({})
        // the remaining parts are kept
        const partial = await run({partial: [{name: 'small', $skip: true}, 'big']})
        partial.should.deep.equal({partial: 'r2'})

        // references to each empty case and outline
        const empty_parts = [
            ...Object.keys(empties).map(name => ({what: 'case', name})),
            ...['nothing', 'blank', 'hidden'].map(name => ({name}))
        ]
        for (const empty_part of empty_parts) {
            const part = {...empty_part, shift: [1, 2, 3], rotate: [10, 20, 30]}
            const referenced = await run({
                ...empties,
                // adding or subtracting nothing
                add: ['big', part],
                subtract: ['big', {...part, operation: 'subtract'}],
                add_first: [part, 'big', '-small'],
                // nothing is left
                only: [part],
                intersect: ['big', {...part, operation: 'intersect'}],
                subtract_from: [part, '-big'],
                intersect_with: [part, '~big'],
                nested: ['intersect', '-small'],
                subtract_empty: ['+empty_list', {...part, operation: 'subtract'}],
                // adding to a result that became empty
                refill: ['big', {...part, operation: 'intersect'}, '-big', 'small'],
                combined: [part, '+empty_list', 'big']
            })
            referenced.should.deep.equal({
                add: 'r2',
                subtract: 'r2',
                add_first: '(r2 - r1)',
                refill: 'r1',
                combined: 'r2'
            })
        }

        // no leftover functions from the dropped parts
        const dropped = await ergogen.process(config({
            empty: [],
            other: ['small'],
            // intersecting with nothing drops what came before
            intersect: ['other', 'small', '~empty', 'big'],
            intersect_outline: ['other', 'small', '~nothing', 'big'],
            // subtracting from nothing has no effect
            subtract: ['empty', '-other', '-small', 'big'],
            subtract_outline: ['nothing', '-other', '-small', 'big'],
            nested: ['intersect', 'subtract', 'intersect_outline', 'subtract_outline']
        }))
        for (const name of ['intersect', 'intersect_outline', 'subtract', 'subtract_outline', 'nested']) {
            dropped.cases[name].jscad.should.include('function big_extrude_1_outline_fn')
            dropped.cases[name].jscad.should.not.include('small_extrude_1_outline_fn')
            dropped.cases[name].jscad.should.not.include('other_case_fn')
        }

        // references to empty cases are still validated
        const bad = extra => run({...empties, bad: [{what: 'case', name: 'empty_list', ...extra}]})
        await bad({extrude: 1}).should.be.rejectedWith('cases.bad.0.extrude')
        await bad({shift: 'nope'}).should.be.rejectedWith('cases.bad.0.shift')
        // and so are empty outlines, even where they change nothing
        const bad_outline = extra => run({bad: ['nothing', {name: 'nothing', operation: 'subtract', ...extra}]})
        await bad_outline({extrude: 0}).should.be.rejectedWith('cases.bad.1.extrude')
        await bad_outline({shift: 'nope'}).should.be.rejectedWith('cases.bad.1.shift')

        // an open outline has a shape, so it isn't skipped
        await run({bad: ['big', '-open']}).should.be.rejected
    })

    it('svg', async function() {
        const result_svg = await ergogen.process(medium, {svg: true})
        result_svg.should.have.nested.property('outlines.export.svg')
        const result_no_svg = await ergogen.process(medium, {svg: false})
        result_no_svg.should.not.have.nested.property('outlines.export.svg')
    })
})