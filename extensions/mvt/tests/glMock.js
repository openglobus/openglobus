// WebGL context that records its calls. A constant is its own name.
export function createGL() {
    const calls = [];
    const gl = new Proxy(
        {},
        {
            get: (target, name) => {
                if (typeof name !== "string") {
                    return undefined;
                }
                if (name === name.toUpperCase()) {
                    return name;
                }
                return (...args) => {
                    calls.push([name, ...args]);
                    return name.startsWith("create") ? { id: calls.length } : undefined;
                };
            }
        }
    );
    return { gl, calls };
}

// A variable location is its name
export const locations = () => new Proxy({}, { get: (target, name) => name });

// Handler of the engine renderer: programs are known by their names
export function createHandler(gl) {
    const added = [];
    return {
        added,
        gl,
        canvas: { width: 1000, height: 750, clientWidth: 800, clientHeight: 600 },
        programs: {},
        framebufferStack: { push: () => {}, popPrev: () => null },
        addProgram(program) {
            added.push(program.name);
            this.programs[program.name] = {
                name: program.name,
                activate: vi.fn(),
                uniforms: locations(),
                attributes: locations()
            };
        }
    };
}

export const names = (calls) => calls.map((c) => c[0]);

export const draws = (calls) => calls.filter((c) => c[0] === "drawElements" || c[0] === "drawArraysInstanced");

export const uniform = (calls, name) =>
    calls.filter((c) => c[0].startsWith("uniform") && c[1] === name).map((c) => c.slice(2));
