const m = require('makerjs')
const kicad5 = require('../../src/templates/kicad5')
const kicad8 = require('../../src/templates/kicad8')
const jszip = require('jszip')
const ergogen = require('../../src/ergogen')
const io = require('../../src/io')
const footprints = require('../../src/footprints')
const points_lib = require('../../src/points')
const Point = require('../../src/point')
const outlines_lib = require('../../src/outlines')
const pcbs_lib = require('../../src/pcbs')
const whats = outlines_lib._whats

describe('Internals', function() {

    it('pcb outline conversion with kicad5', function() {
        // warn on unknown path type
        sinon.stub(m.model, 'walk').callsFake(function(model, config) {
            config.onPath({pathContext: {type: 'nonexistent'}})
        })
        kicad5.convert_outline.bind(this).should.throw("Can't convert path type")
    })

    it('pcb outline conversion with kicad8', function() {
        // warn on unknown path type
        sinon.stub(m.model, 'walk').callsFake(function(model, config) {
            config.onPath({pathContext: {type: 'nonexistent'}})
        })
        kicad8.convert_outline.bind(this).should.throw("Can't convert path type")
    })

    it('injection', function() {
        // warn on unknown injection type
        ergogen.inject.bind(this, 'nonexistent', 'name', 'value').should.throw('Unknown injection type')
    })

    // a 10x10 square with its corner on the anchor point
    const square_outline = (config, name, points, outlines, units) => {
        return [() => [new m.models.Rectangle(10, 10), {low: [0, 0], high: [10, 10]}], units]
    }
    const outline_config = what => ({
        points: { zones: { matrix: { columns: { pos: { key: { x: 0, y: 0 } } } } } },
        outlines: { test: [ { what } ] }
    })
    const prototype_names = ['constructor', 'toString', '__proto__']

    it('should replace outline types with later injections', async function() {
        const registry_before = Object.keys(whats)
        const svg_rectangle = outline_config('rectangle')
        svg_rectangle.outlines.test[0].accuracy = 0.001
        // two built-in types, a library outline, and Object.prototype names (which the registry does not inherit)
        const replaced = ['rectangle', 'svg', 'choc_hotswap_socket']
        const originals = replaced.map(what => whats[what])
        for (const what of prototype_names) {
            await ergogen.process(outline_config(what)).should.be.rejectedWith('should be one of')
        }
        try {
            for (const what of [...replaced, ...prototype_names]) {
                const first = sinon.spy(square_outline)
                const second = sinon.spy(square_outline)
                ergogen.inject('outline', what, first)
                ergogen.inject('outline', what, second)
                // the latest injection is used, without any built-in keys
                const result = await ergogen.process(outline_config(what))
                result.outlines.test.dxf.should.exist
                first.called.should.be.false
                second.calledOnce.should.be.true
            }
        } finally {
            for (const [index, what] of replaced.entries()) ergogen.inject('outline', what, originals[index])
            for (const what of prototype_names) delete whats[what]
        }

        // restoring the originals brings back the built-in behavior
        Object.keys(whats).should.deep.equal(registry_before)
        replaced.map(what => whats[what]).should.deep.equal(originals)
        await ergogen.process(svg_rectangle).should.be.rejectedWith('Unexpected key "accuracy"')
    })

    it('should inject bundled outlines with prototype and built-in names', async function() {
        const registry_before = Object.keys(whats)
        const original_rectangle = whats.rectangle
        const zip = new jszip()
        zip.file('config.yaml', [
            'points.zones.matrix.columns.pos.key: {x: 0, y: 0}',
            'outlines.js_test: [{what: constructor}]',
            'outlines.svg_test: [{what: __proto__}]',
            // the built-in rectangle would reject the svg-only "accuracy" key
            'outlines.builtin_test: [{what: rectangle, accuracy: 0.001}]'
        ].join('\n'))
        zip.file('outlines/constructor.js', 'const m = require("makerjs")\nmodule.exports = (config, name, points, outlines, units) => [() => [new m.models.Rectangle(10, 10), {low: [0, 0], high: [10, 10]}], units]')
        zip.file('outlines/__proto__.svg', '<svg><path d="M 0 0 L 10 0 L 10 10 L 0 10 Z" /></svg>')
        zip.file('outlines/rectangle.svg', '<svg><path d="M 0 0 L 10 0 L 10 10 Z" /></svg>')
        const [config_text, injections] = await io.unpack(zip)
        try {
            for (const [type, name, value] of injections) ergogen.inject(type, name, value)
            const result = await ergogen.process(config_text)
            result.outlines.js_test.dxf.should.exist
            result.outlines.svg_test.dxf.should.exist
            result.outlines.builtin_test.dxf.should.exist
        } finally {
            for (const what of prototype_names) delete whats[what]
            ergogen.inject('outline', 'rectangle', original_rectangle)
        }
        Object.keys(whats).should.deep.equal(registry_before)
    })

    it('should overwrite existing injections on duplicate register calls', async function() {
        ergogen.inject('footprint', 'overwrite_footprint', {params: {}, body: () => 'first-footprint-body'})
        ergogen.inject('footprint', 'overwrite_footprint', {params: {}, body: () => 'second-footprint-body'})
        const result = await ergogen.process({
            points: {zones: {matrix: null}},
            outlines: {box: [{what: 'rectangle', size: 20}]},
            pcbs: {board: {outlines: {board: {outline: 'box'}}, footprints: [{what: 'overwrite_footprint', where: true}]}}
        })
        result.pcbs.board.should.contain('second-footprint-body')
        result.pcbs.board.should.not.contain('first-footprint-body')
    })

    it('should validate injected outline functions', function() {
        for (const bad of [{}, null]) {
            ergogen.inject.bind(this, 'outline', 'bad', bad).should.throw('Outline "bad" should be a function!')
            Object.prototype.hasOwnProperty.call(whats, 'bad').should.be.false
        }
    })

    it('should validate bundled outline modules and reject duplicate names', async function() {
        const bundle_with = files => {
            const zip = new jszip()
            zip.file('config.yaml', 'points.zones.matrix: null')
            for (const [file_path, content] of Object.entries(files)) {
                zip.file(file_path, content)
            }
            return zip
        }

        await io.unpack(bundle_with({'outlines/empty.js': '// no module.exports'}))
            .should.be.rejectedWith('Outline "empty" should export a function!')
        await io.unpack(bundle_with({'outlines/obj.js': 'module.exports = {}'}))
            .should.be.rejectedWith('Outline "obj" should export a function!')
        await io.unpack(bundle_with({
            'outlines/dup.js': 'module.exports = () => {}',
            'outlines/dup.svg': '<svg><path d="M 0 0 L 10 0 L 10 10 Z" /></svg>'
        })).should.be.rejectedWith('Duplicate outline "dup" in bundle!')
    })

    it('should evaluate mirror axes and outline expansions once', function() {
        let calls = 0
        const units = {count: () => ++calls * 2}
        points_lib._parse_axis('count()', 'mirror', {}, units).should.equal(2)
        calls.should.equal(1)
        // a point name still wins over a unit of the same name
        const points = {matrix: new Point(4, 0, 0, {name: 'matrix'})}
        points_lib._parse_axis('matrix', 'mirror', points, {matrix: 2}).should.equal(4)

        calls = 0
        const grown = part => m.exporter.toDXF(outlines_lib.parse({
            grown: [{what: 'rectangle', where: true, size: 10, ...part}]
        }, points, units).grown)
        grown({expand: 'count()'}).should.equal(grown({expand: 2}))
        // math in parentheses is still a number, not a shorthand
        grown({expand: '(count() + 1)'}).should.equal(grown({expand: 5}))
        // a shorthand evaluates only the part before its suffix
        grown({expand: 'count()>'}).should.equal(grown({expand: 6, joints: 1}))
        calls.should.equal(3)
        grown.bind(this, {expand: 'count()x'}).should.throw('it should end with one of')
    })

    it('should evaluate footprint param defaults once', function() {
        try {
            ergogen.inject('footprint', 'counted_test', {
                params: {num: 'count()', flag: false},
                body: p => `(num ${p.num}) (flag ${p.flag})`
            })
            let calls = 0
            const place = pcbs_lib._footprint({}, () => 1, () => 'E1', {count: () => ++calls}, {})
            const point = new Point(0, 0, 0, {name: 'matrix'})
            place({what: 'counted_test'}, 'name', point).should.equal('(num 1) (flag false)')
            // a boolean param written as math is evaluated once too
            place({what: 'counted_test', params: {flag: 'count() == 3'}}, 'name', point).should.equal('(num 2) (flag true)')
            calls.should.equal(3)
        } finally {
            delete footprints.counted_test
        }
    })

    it('should place parameterless custom footprints and validate params', async function() {
        const registry_before = Object.keys(footprints)
        const body = p => `(module bare (layer F.Cu) ${p.at} (fp_text reference ${p.ref}))`
        const config_for = (what, extra={}) => ({
            points: {zones: {matrix: null}},
            pcbs: {board: {footprints: {mark: {what, ...extra}}}}
        })
        const mirrored_config_for = (what, extra={}) => ({
            points: {mirror: 50, zones: {matrix: {anchor: {shift: [10, 20]}}}},
            pcbs: {board: {footprints: {mark: {what, where: true, asym: 'both', ...extra}}}}
        })
        const added = [
            'bare_empty_params',
            'bare_no_params',
            'bare_undefined_params',
            'bare_bundled',
            'bare_invalid_params'
        ]

        try {
            ergogen.inject('footprint', 'bare_empty_params', {params: {}, body})
            ergogen.inject('footprint', 'bare_no_params', {body})
            ergogen.inject('footprint', 'bare_undefined_params', {params: undefined, body})

            // omitting params or setting it to undefined matches params: {}
            const expected = (await ergogen.process(config_for('bare_empty_params'))).pcbs.board
            expected.should.contain('(module bare (layer F.Cu) (at 0 0 0) (fp_text reference _1))')
            await ergogen.process(config_for('bare_no_params')).should.eventually.have.nested.property('pcbs.board', expected)
            await ergogen.process(config_for('bare_no_params', {params: {}})).should.eventually.have.nested.property('pcbs.board', expected)
            await ergogen.process(config_for('bare_undefined_params')).should.eventually.have.nested.property('pcbs.board', expected)

            // mirrored placement matches params: {}
            const expected_mirrored = (await ergogen.process(mirrored_config_for('bare_empty_params'))).pcbs.board
            expected_mirrored.should.contain('(module bare (layer F.Cu) (at 10 -20 0) (fp_text reference _1))')
            expected_mirrored.should.contain('(module bare (layer F.Cu) (at 90 -20 0) (fp_text reference _2))')
            await ergogen.process(mirrored_config_for('bare_no_params')).should.eventually.have.nested.property('pcbs.board', expected_mirrored)
            await ergogen.process(mirrored_config_for('bare_no_params', {params: {mirror: {}}})).should.eventually.have.nested.property('pcbs.board', expected_mirrored)

            // bundled footprint without params loads and places the same way
            const zip = new jszip()
            zip.file('footprints/bare_bundled.js', 'module.exports = {\n    body: p => `(module bare (layer F.Cu) ${p.at} (fp_text reference ${p.ref}))`\n}')
            zip.file('config.yaml', [
                'points:',
                '  zones:',
                '    matrix:',
                'pcbs:',
                '  board:',
                '    footprints:',
                '      mark:',
                '        what: bare_bundled'
            ].join('\n'))
            const [config_text, injections] = await io.unpack(zip)
            for (const [type, name, value] of injections) ergogen.inject(type, name, value)
            await ergogen.process(config_text).should.eventually.have.nested.property('pcbs.board', expected)

            // unexpected params in config are still rejected, including mirror overrides
            await ergogen.process(config_for('bare_no_params', {params: {foo: 1}}))
                .should.be.rejectedWith('Unexpected key "foo" within field "pcbs.board.footprints.mark.params"!')
            await ergogen.process(mirrored_config_for('bare_no_params', {params: {mirror: {foo: 1}}}))
                .should.be.rejectedWith('Unexpected key "foo" within field "pcbs.board.footprints.mark.params"!')

            // defined non-object params on the footprint itself are rejected
            for (const bad of [null, [], 'bad', 123, false]) {
                ergogen.inject('footprint', 'bare_invalid_params', {params: bad, body})
                await ergogen.process(config_for('bare_invalid_params'))
                    .should.be.rejectedWith('Footprint "bare_invalid_params" params should be an object!')
            }
        } finally {
            for (const name of added) delete footprints[name]
        }

        Object.keys(footprints).should.deep.equal(registry_before)
    })
})



