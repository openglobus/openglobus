import { Layer } from "../layer/Layer";
import { Segment } from "./Segment";
import { Material } from "../layer/Material";

class Slice {
    public segment: Segment;
    public layers: Layer[];
    public tileOffsetArr: Float32Array;
    public layerOpacityArr: Float32Array;

    constructor(segment: Segment) {
        this.segment = segment;
        this.layers = [];
        this.tileOffsetArr = new Float32Array(segment.planet.SLICE_SIZE_4);
        this.layerOpacityArr = new Float32Array(segment.planet.SLICE_SIZE);
    }

    public clear() {
        // @ts-ignore
        this.layers = null;
        // @ts-ignore
        this.tileOffsetArr = null;
        // @ts-ignore
        this.layerOpacityArr = null;
    }

    public append(layer: Layer, material: Material) {
        let n = this.layers.length;

        this.layers.push(layer);

        this.layerOpacityArr[n] = layer.screenOpacity;

        let n4 = n * 4;

        let arr = layer.applyMaterial(material);
        this.tileOffsetArr[n4] = arr[0];
        this.tileOffsetArr[n4 + 1] = arr[1];
        this.tileOffsetArr[n4 + 2] = arr[2];
        this.tileOffsetArr[n4 + 3] = arr[3];
    }

    /**
     * Sets the uniforms of the slice layers before the segment is drawn, in the screen and the picking passes.
     * An extension can wrap it together with append to give the segment shader more data per layer.
     * @param {WebGL2RenderingContext} gl - WebGL context.
     * @param {Object} shu - Uniform locations of the segment program.
     */
    public uniforms(gl: WebGL2RenderingContext, shu: { [id: string]: WebGLUniformLocation }) {
        gl.uniform4fv(shu.tileOffsetArr, this.tileOffsetArr);
        gl.uniform1fv(shu.layerOpacityArr, this.layerOpacityArr);
    }
}

export { Slice };
