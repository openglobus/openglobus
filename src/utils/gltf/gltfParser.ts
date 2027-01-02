import { DecoderModule } from "draco3d";
import { Entity } from "../../entity";
import { Quat } from "../../math/Quat";
import { Vec3 } from "../../math/Vec3";
import { Mat4, NumberArray16 } from "../../math/Mat4";
import { Object3d } from "../../Object3d";
import { fnv1a32, normalizeUri } from "../shared";
import { LINEAR } from "../colorSpace";
import { setTextureResourceMeta } from "../textureResourceMeta";
import { Glb } from "./glbParser";
import {
    Accessor,
    AccessorComponentType,
    AccessorDataType,
    GltfData,
    GltfMetadata,
    TextureImage,
    Material,
    Mesh,
    Primitive,
    PrimitiveMode,
    MimeType,
    GltfNode,
    GltfMesh,
    GltfPrimitive
} from "./types";
import type { TypedArray } from "../shared";

// Keeps fully transmissive glass visible
const GLASS_OPACITY = 0.05;

export class Gltf {
    private static _dracoDecoderModule: DecoderModule | null = null;

    public static connectDracoDecoderModule(decoder: any): void {
        Gltf._dracoDecoderModule = decoder;
    }

    public static async loadGlb(url: string) {
        const data = await Glb.load(url);
        return new Gltf(data, url);
    }

    public static async loadGltf(url: string) {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Unable to load '${url}'`);
        }
        const gltf: GltfMetadata = await response.json();
        const bin = await Promise.all(
            (gltf.buffers || []).map(async (buffer) => {
                const res = await fetch(normalizeUri(buffer.uri!, url));
                if (!res.ok) {
                    throw new Error(`Unable to load buffer '${buffer.uri}'`);
                }
                return res.arrayBuffer();
            })
        );
        return new Gltf({ gltf, bin }, url);
    }

    private _materials: Material[] = [];
    private _images: TextureImage[] = [];
    public meshes: Mesh[] = [];
    protected _gltfBaseUri?: string;

    constructor(
        private gltf: GltfData,
        gltfBaseUri?: string
    ) {
        this._gltfBaseUri = gltfBaseUri ? normalizeUri(gltfBaseUri) : undefined;
        if (gltf.gltf.extensionsRequired?.includes("KHR_draco_mesh_compression") && Gltf._dracoDecoderModule === null) {
            throw new Error("Unable to import GLTF. Draco decoder module is not connected");
        }
        this._initImages();
        this._initMaterials();
        this._initMeshes();
    }

    public getObjects3d(): Object3d[] {
        const result: Object3d[] = [];
        for (let m = 0; m < this.meshes.length; m++) {
            for (let p = 0; p < this.meshes[m].primitives.length; p++) {
                if (this.meshes[m].primitives[p].object3d !== undefined) {
                    result.push(this.meshes[m].primitives[p].object3d!);
                }
            }
        }
        return result;
    }

    /**
     * Creates entities of the model. A root entity with more than one part is a batch, see `Entity.batch`.
     * @public
     * @returns {Entity[]} - Root entities.
     */
    public toEntities(): Entity[] {
        const result: Entity[] = [];
        for (const scene of this.gltf.gltf.scenes) {
            if (scene === undefined || scene.nodes === undefined) {
                return [];
            }
            for (const node of scene.nodes) {
                const nodeData = this.gltf.gltf.nodes[node];
                if (nodeData.mesh === undefined && nodeData.children === undefined) {
                    continue;
                }
                const entity = this._nodeToEntity(nodeData);
                entity.batch = this._hasManyParts(entity);
                result.push(entity);
            }
        }

        return result;
    }

    /**
     * Returns true at the second part, without going through the whole hierarchy.
     */
    private _hasManyParts(root: Entity): boolean {
        const entities = [root];
        let numParts = 0;
        while (entities.length > 0) {
            const entity = entities.pop()!;
            if (entity.geoObject && ++numParts > 1) {
                return true;
            }
            entities.push(...entity.childEntities);
        }
        return false;
    }

    private _nodeToEntity(node: GltfNode, parent?: Entity): Entity {
        const entity = new Entity({
            name: node.name,
            cartesian: new Vec3(0, 0, 0),
            relativePosition: parent !== undefined
        });
        let meshEntity: Entity | null = null;
        if (node.mesh !== undefined) {
            meshEntity = this.meshToEntity(this.meshes[node.mesh], parent);
            entity.appendChild(meshEntity);
        }
        if (node.matrix !== undefined) {
            const mat = new Mat4();
            mat.set(node.matrix as NumberArray16);
            entity.setCartesian3v(mat.getPosition());
            entity.setDirectQuaternionRotation(mat.getQuat());
            entity.setScale3v(mat.getScaling());
        }
        if (node.translation !== undefined && node.matrix === undefined) {
            entity.relativePosition = true;
            entity.setCartesian(node.translation[0], node.translation[1], node.translation[2]);
        }
        if (node.rotation !== undefined && node.matrix === undefined) {
            entity.setDirectQuaternionRotation(
                new Quat(node.rotation[0], node.rotation[1], node.rotation[2], node.rotation[3])
            );
        }
        if (node.scale !== undefined && node.matrix === undefined) {
            entity.setScale3v(new Vec3(node.scale[0], node.scale[1], node.scale[2]));
        }

        if (node.children !== undefined) {
            for (const child of node.children) {
                const childEntity = this._nodeToEntity(this.gltf.gltf.nodes[child], entity);
                if (meshEntity) {
                    meshEntity.appendChild(childEntity);
                } else {
                    entity.appendChild(childEntity);
                }
            }
        }
        return entity;
    }

    public meshToEntity(mesh: Mesh, parent?: Entity): Entity {
        const entity = new Entity({
            name: mesh.name,
            cartesian: new Vec3(0, 0, 0),
            relativePosition: true,
            independentPicking: true
        });
        mesh.primitives.map((primitive) => {
            entity.appendChild(
                new Entity({
                    name: primitive.name,
                    relativePosition: true,
                    geoObject: {
                        object3d: primitive.object3d,
                        tag: primitive.name
                    }
                })
            );
        });
        return entity;
    }

    private _initImages() {
        if (!this.gltf.gltf.images) {
            return;
        }
        for (let imageIndex = 0; imageIndex < this.gltf.gltf.images.length; imageIndex++) {
            const image = this.gltf.gltf.images[imageIndex];
            const isDataUri = !!image.uri && this._isDataUri(image.uri);
            const sourceUri = image.uri && !isDataUri ? normalizeUri(image.uri, this._gltfBaseUri) : undefined;
            const resolvedUri = sourceUri || (isDataUri ? image.uri : undefined);
            const element = this._getImage(image.mimeType, image.bufferView, resolvedUri);
            const byteLength =
                image.bufferView !== undefined
                    ? this.gltf.gltf.bufferViews[image.bufferView]?.byteLength
                    : isDataUri
                      ? image.uri?.length
                      : undefined;

            const resourceKey = this._buildImageResourceKey(image.mimeType, image.bufferView, sourceUri, image.uri);

            if (!resourceKey) {
                console.warn(
                    `[Gltf] Image at index ${imageIndex} has neither 'uri' nor 'bufferView'; texture resource key is unavailable.`
                );
            }

            setTextureResourceMeta(element, {
                resourceKey,
                sourceUri,
                mimeType: image.mimeType,
                byteLength
            });

            this._images.push({
                src: resolvedUri,
                element,
                mimeType: image.mimeType,
                name: image.name
            });
        }
    }

    private _getImage(mimeType?: MimeType, bufferView?: number, sourceUri?: string): HTMLImageElement | undefined {
        if (bufferView !== undefined && mimeType) {
            const view = this.gltf.gltf.bufferViews[bufferView];
            const url = URL.createObjectURL(
                new Blob([this.gltf.bin[view.buffer].slice(view.byteOffset, view.byteOffset + view.byteLength)], {
                    type: mimeType
                })
            );
            const img = new Image();
            img.src = url;
            return img;
        }

        if (sourceUri) {
            const img = new Image();
            img.src = sourceUri;
            return img;
        }
    }

    private _getTextureImage(textureIndex?: number): TextureImage | undefined {
        if (textureIndex === undefined) {
            return;
        }
        const texture = this.gltf.gltf.textures?.[textureIndex];
        if (!texture) {
            return;
        }
        const source = texture.source;
        if (source === undefined) {
            return;
        }
        return this._images[source];
    }

    protected _buildImageResourceKey(
        mimeType?: MimeType,
        bufferViewIndex?: number,
        sourceUri?: string,
        rawUri?: string
    ): string | undefined {
        if (rawUri && this._isDataUri(rawUri)) {
            return [
                "gltf-image",
                `data:${this._hashString(rawUri)}`,
                `mime:${mimeType ?? "none"}`,
                `len:${rawUri.length}`
            ].join("|");
        }

        if (sourceUri) {
            return ["gltf-image", `uri:${sourceUri}`, `mime:${mimeType ?? "none"}`].join("|");
        }

        if (bufferViewIndex !== undefined) {
            const bufferView = this.gltf.gltf.bufferViews[bufferViewIndex];
            const bytes = this._getBufferViewBytes(bufferViewIndex);
            return [
                "gltf-image",
                `bytes:${this._hashBytes(bytes)}`,
                `mime:${mimeType ?? "none"}`,
                `len:${bufferView?.byteLength ?? bytes.byteLength}`
            ].join("|");
        }

        return undefined;
    }

    protected _getBufferViewBytes(bufferViewIndex: number): Uint8Array {
        const view = this.gltf.gltf.bufferViews[bufferViewIndex];
        const byteOffset = view.byteOffset || 0;
        return new Uint8Array(this.gltf.bin[view.buffer], byteOffset, view.byteLength);
    }

    protected _hashBytes(bytes: Uint8Array): string {
        return fnv1a32(bytes);
    }

    protected _hashString(value: string): string {
        return fnv1a32(new TextEncoder().encode(value));
    }

    protected _isDataUri(uri: string): boolean {
        return uri.startsWith("data:");
    }

    private _initMaterials() {
        if (!this.gltf.gltf.materials) {
            return;
        }
        for (const material of this.gltf.gltf.materials) {
            const mat: Material = {
                name: material.name,
                emissiveFactor: material.emissiveFactor,
                alphaMode: material.alphaMode,
                alphaCutoff: material.alphaCutoff,
                doubleSided: material.doubleSided
            };
            if (material.pbrMetallicRoughness) {
                if (material.pbrMetallicRoughness.baseColorFactor) {
                    mat.baseColorFactor = material.pbrMetallicRoughness.baseColorFactor;
                }
                if (material.pbrMetallicRoughness.metallicFactor !== undefined) {
                    mat.metallicFactor = material.pbrMetallicRoughness.metallicFactor;
                }
                if (material.pbrMetallicRoughness.roughnessFactor !== undefined) {
                    mat.roughnessFactor = material.pbrMetallicRoughness.roughnessFactor;
                }
                if (material.pbrMetallicRoughness.baseColorTexture) {
                    const image = this._getTextureImage(material.pbrMetallicRoughness.baseColorTexture.index);
                    if (image) {
                        mat.baseColorTexture = {
                            image,
                            texCoord: material.pbrMetallicRoughness.baseColorTexture.texCoord
                        };
                    }
                }
                if (material.pbrMetallicRoughness.metallicRoughnessTexture) {
                    const image = this._getTextureImage(material.pbrMetallicRoughness.metallicRoughnessTexture.index);
                    if (image) {
                        mat.metallicRoughnessTexture = {
                            image,
                            texCoord: material.pbrMetallicRoughness.metallicRoughnessTexture.texCoord
                        };
                    }
                }
            }
            const specGloss = material.extensions?.KHR_materials_pbrSpecularGlossiness;
            if (specGloss) {
                if (!mat.baseColorFactor && specGloss.diffuseFactor) {
                    mat.baseColorFactor = specGloss.diffuseFactor;
                }
                if (!mat.baseColorTexture && specGloss.diffuseTexture) {
                    const image = this._getTextureImage(specGloss.diffuseTexture.index);
                    if (image) {
                        mat.baseColorTexture = {
                            image,
                            texCoord: specGloss.diffuseTexture.texCoord
                        };
                    }
                }
                if (mat.roughnessFactor === undefined && specGloss.glossinessFactor !== undefined) {
                    mat.roughnessFactor = Math.min(Math.max(1 - specGloss.glossinessFactor, 0), 1);
                }
                if (specGloss.specularGlossinessTexture) {
                    const image = this._getTextureImage(specGloss.specularGlossinessTexture.index);
                    if (image) {
                        mat.specularGlossinessTexture = {
                            image,
                            texCoord: specGloss.specularGlossinessTexture.texCoord
                        };
                        // Fallback: this renderer currently works with metallicRoughnessTexture only.
                        if (!mat.metallicRoughnessTexture) {
                            mat.metallicRoughnessTexture = mat.specularGlossinessTexture;
                        }
                    }
                }
            }

            const transmission = material.extensions?.KHR_materials_transmission;
            if (transmission?.transmissionFactor && !transmission.transmissionTexture) {
                const [r, g, b, a = 1] = mat.baseColorFactor || [1, 1, 1];
                const opacity = 1 - transmission.transmissionFactor * (1 - GLASS_OPACITY);
                mat.baseColorFactor = [r, g, b, Math.min(a, opacity)];
            }

            if (material.normalTexture) {
                const image = this._getTextureImage(material.normalTexture.index);
                if (image) {
                    mat.normalTexture = {
                        image,
                        texCoord: material.normalTexture.texCoord,
                        scale: material.normalTexture.scale
                    };
                }
            }
            if (material.occlusionTexture) {
                const image = this._getTextureImage(material.occlusionTexture.index);
                if (image) {
                    mat.occlusionTexture = {
                        image,
                        texCoord: material.occlusionTexture.texCoord,
                        strength: material.occlusionTexture.strength
                    };
                }
            }
            if (material.emissiveTexture) {
                const image = this._getTextureImage(material.emissiveTexture.index);
                if (image) {
                    mat.emissiveTexture = {
                        image,
                        texCoord: material.emissiveTexture.texCoord
                    };
                }
            }
            this._materials.push(mat);
        }
    }

    private _initMeshes() {
        this.meshes = [];
        for (let m = 0; m < this.gltf.gltf.meshes.length; m++) {
            const meshData = this.gltf.gltf.meshes[m];
            const mesh: Mesh = {
                name: meshData.name,
                primitives: []
            };
            for (let i = 0; i < meshData.primitives.length; i++) {
                mesh.primitives.push(this._buildPrimitive(meshData, meshData.primitives[i], `${m}-${i}`));
            }
            this.meshes.push(mesh);
        }
    }

    private _buildPrimitive(meshData: GltfMesh, primitiveData: GltfPrimitive, index: string): Primitive {
        let primitive: Primitive;
        const material = this._materials[primitiveData.material ?? 0];
        const materialName = material?.name ?? "material";
        const texcoord = material?.baseColorTexture?.texCoord
            ? `TEXCOORD_${material.baseColorTexture.texCoord}`
            : `TEXCOORD_0`;
        if (primitiveData.extensions?.KHR_draco_mesh_compression) {
            const dracoExt = primitiveData.extensions.KHR_draco_mesh_compression;
            const bufferView = this.gltf.gltf.bufferViews[dracoExt.bufferView];
            const bvOffset = bufferView.byteOffset || 0;
            const draco: DecoderModule = Gltf._dracoDecoderModule as DecoderModule;
            const decoder = new draco.Decoder();
            const decoderBuffer = new draco.DecoderBuffer();
            decoderBuffer.Init(
                new Int8Array(this.gltf.bin[bufferView.buffer].slice(bvOffset, bvOffset + bufferView.byteLength)),
                bufferView.byteLength
            );

            const geometryType = decoder.GetEncodedGeometryType(decoderBuffer);
            if (geometryType !== draco.TRIANGULAR_MESH) {
                throw new Error("Draco compressed data is not a mesh");
            }

            const mesh = new draco.Mesh();
            const status = decoder.DecodeBufferToMesh(decoderBuffer, mesh);
            if (!status.ok() || mesh.ptr === 0) {
                throw new Error("Failed to decode Draco mesh");
            }

            const numFaces = mesh.num_faces();
            const numIndices = numFaces * 3;
            const indices = new Uint32Array(numIndices);
            const ia = new draco.DracoInt32Array();
            for (let i = 0; i < numFaces; i++) {
                decoder.GetFaceFromMesh(mesh, i, ia);
                indices[i * 3] = ia.GetValue(0);
                indices[i * 3 + 1] = ia.GetValue(1);
                indices[i * 3 + 2] = ia.GetValue(2);
            }
            draco.destroy(ia);

            const attributes: { [name: string]: Float32Array } = {};
            for (const gltfAttrName in dracoExt.attributes) {
                const attrId = dracoExt.attributes[gltfAttrName];
                const dracoAttr = decoder.GetAttributeByUniqueId(mesh, attrId);
                const numPoints = mesh.num_points();
                const numComponents = dracoAttr.num_components(); // 3 for POSITION, 2 for UVs, etc.

                const attrArray = new draco.DracoFloat32Array();
                decoder.GetAttributeFloatForAllPoints(mesh, dracoAttr, attrArray);

                const typedArray = new Float32Array(numPoints * numComponents);
                for (let i = 0; i < typedArray.length; i++) {
                    typedArray[i] = attrArray.GetValue(i);
                }
                draco.destroy(attrArray);

                attributes[gltfAttrName] = typedArray;
            }

            // Cleanup
            draco.destroy(mesh);
            draco.destroy(decoderBuffer);
            draco.destroy(decoder);

            primitive = {
                name: `${meshData.name}/${materialName}/${index}`,
                vertices: attributes.POSITION,
                indices: indices,
                mode: primitiveData.mode ? primitiveData.mode : PrimitiveMode.triangles,
                material: material || undefined,
                normals: attributes.NORMAL || undefined,
                texCoords: undefined
            };
        } else {
            const texcoordAccessorKey = texcoord ? primitiveData.attributes[texcoord] : undefined;
            const texcoordAccessor =
                texcoordAccessorKey !== undefined ? this.gltf.gltf.accessors[texcoordAccessorKey] : undefined;
            primitive = {
                name: `${meshData.name}/${materialName}/${index}`,
                indices:
                    primitiveData.indices !== undefined
                        ? Gltf._access(this.gltf.gltf.accessors[primitiveData.indices], this.gltf)
                        : undefined,
                mode: primitiveData.mode ? primitiveData.mode : PrimitiveMode.triangles,
                material: material || undefined,
                vertices: Gltf._access(this.gltf.gltf.accessors[primitiveData.attributes.POSITION], this.gltf),
                normals:
                    primitiveData.attributes.NORMAL !== undefined
                        ? Gltf._access(this.gltf.gltf.accessors[primitiveData.attributes.NORMAL], this.gltf)
                        : undefined,
                texCoords: texcoordAccessor ? Gltf._access(texcoordAccessor, this.gltf) : undefined
            };
        }
        primitive.object3d = Gltf._toObject3d(primitive);
        return primitive;
    }

    private static _toObject3d(primitive: Primitive): Object3d {
        return new Object3d({
            name: primitive.name,
            vertices: Array.from(primitive.vertices),
            normals: primitive.normals ? Array.from(primitive.normals) : undefined,
            texCoords: primitive.texCoords ? Array.from(primitive.texCoords) : undefined,
            indices: primitive.indices ? Array.from(primitive.indices) : undefined,
            normalTextureImage: primitive.material?.normalTexture?.image.element,
            normalTextureSrc: primitive.material?.normalTexture?.image.src,
            colorTextureImage: primitive.material?.baseColorTexture?.image.element,
            colorTextureSrc: primitive.material?.baseColorTexture?.image.src,
            ambientOcclusionTextureImage: primitive.material?.occlusionTexture?.image.element,
            ambientOcclusionTextureSrc: primitive.material?.occlusionTexture?.image.src,
            metallicRoughnessTextureImage: primitive.material?.metallicRoughnessTexture?.image.element,
            metallicRoughnessTextureSrc: primitive.material?.metallicRoughnessTexture?.image.src,
            metallic: primitive.material?.metallicFactor,
            roughness: primitive.material?.roughnessFactor,
            ambientOcclusion: primitive.material?.occlusionTexture?.strength,
            color: primitive.material?.baseColorFactor,
            colorSpace: LINEAR
        });
    }

    private static _access(accessor: Accessor, gltf: GltfData): TypedArray {
        const bufferView = gltf.gltf.bufferViews[accessor.bufferView];
        const arrbuff = gltf.bin[bufferView.buffer];
        let offset = bufferView.byteOffset || 0;
        if (accessor.byteOffset !== undefined) {
            offset += accessor.byteOffset;
        }
        switch (accessor.type) {
            case AccessorDataType.scalar:
                return this._getTensor(arrbuff, offset, accessor, 1, bufferView.byteStride);
            case AccessorDataType.vec2:
                return this._getTensor(arrbuff, offset, accessor, 2, bufferView.byteStride);
            case AccessorDataType.vec3:
                return this._getTensor(arrbuff, offset, accessor, 3, bufferView.byteStride);
            case AccessorDataType.vec4:
            case AccessorDataType.mat2:
                return this._getTensor(arrbuff, offset, accessor, 4, bufferView.byteStride);
            case AccessorDataType.mat3:
                return this._getTensor(arrbuff, offset, accessor, 9, bufferView.byteStride);
            case AccessorDataType.mat4:
                return this._getTensor(arrbuff, offset, accessor, 16, bufferView.byteStride);
            default:
                throw new Error("Unknown accessor type");
        }
    }

    private static _getTensorConstructor(componentType: AccessorComponentType) {
        switch (componentType) {
            case AccessorComponentType.ushort:
                return Uint16Array;
            case AccessorComponentType.short:
                return Int16Array;
            case AccessorComponentType.uint:
                return Uint32Array;
            case AccessorComponentType.float:
                return Float32Array;
            case AccessorComponentType.ubyte:
                return Uint8Array;
            case AccessorComponentType.byte:
                return Int8Array;
            default:
                throw new Error("Unknown component type");
        }
    }

    /**
     * Views the accessor data in the buffer without copying, unless the data is interleaved.
     */
    private static _getTensor(
        buffer: ArrayBuffer,
        byteOffset: number,
        accessor: Accessor,
        numOfComponents: number,
        byteStride?: number
    ): TypedArray {
        const TypedArrayCtor = this._getTensorConstructor(accessor.componentType);
        const elementSize = numOfComponents * TypedArrayCtor.BYTES_PER_ELEMENT;
        const length = accessor.count * numOfComponents;

        if (!byteStride || byteStride === elementSize) {
            return new TypedArrayCtor(buffer, byteOffset, length);
        }

        const result = new TypedArrayCtor(length);
        for (let i = 0; i < accessor.count; i++) {
            const element = new TypedArrayCtor(buffer, byteOffset + i * byteStride, numOfComponents);
            result.set(element, i * numOfComponents);
        }
        return result;
    }
}
