type Version = [number, number, number, (string | number)[]];
type Comparator = [string, Version];

const VERSION_RE = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parsePart(s: string | undefined): number | null {
    return s === undefined || s === "x" || s === "X" || s === "*" ? null : Number(s);
}

function parsePre(s: string | undefined): (string | number)[] {
    return s ? s.split(".").map((id) => (/^\d+$/.test(id) ? Number(id) : id)) : [];
}

function comparePre(a: (string | number)[], b: (string | number)[]): number {
    if (!a.length || !b.length) {
        return b.length - a.length;
    }

    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = a[i],
            y = b[i];

        if (x === undefined) return -1;
        if (y === undefined) return 1;
        if (x === y) continue;
        if (typeof x === "number" && typeof y === "number") return x < y ? -1 : 1;
        if (typeof x === "number") return -1;
        if (typeof y === "number") return 1;

        return x < y ? -1 : 1;
    }
    return 0;
}

function compare(a: Version, b: Version): number {
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || comparePre(a[3], b[3]);
}

/**
 * Parses a version, returns null when it is not a full semver version.
 * @param {string} v - Version, e.g. "1.2.3-rc.1".
 * @returns {Array | null} -
 */
export function parseVersion(v: string): Version | null {
    const m = VERSION_RE.exec(v.trim());

    if (!m || m[2] === undefined || m[3] === undefined) {
        return null;
    }

    const p = [parsePart(m[1]), parsePart(m[2]), parsePart(m[3])];

    if (p.includes(null)) {
        return null;
    }

    return [p[0]!, p[1]!, p[2]!, parsePre(m[4])];
}

/**
 * Compares two versions, returns a negative number, zero or a positive number.
 * @param {string} a - Version.
 * @param {string} b - Version.
 * @returns {number} -
 */
export function compareVersions(a: string, b: string): number {
    return compare(parseVersion(a)!, parseVersion(b)!);
}

/** One comparator like "^1.2", ">=1.0.0-rc.1" or "1.x" to the list of plain comparators. */
function desugar(op: string, s: string): Comparator[] | null {
    const m = VERSION_RE.exec(s);

    if (!m) return null;

    const M = parsePart(m[1]),
        mi = parsePart(m[2]),
        p = parsePart(m[3]),
        pre = parsePre(m[4]);

    if (M === null) {
        return op === "<" || op === ">" ? [["<", [0, 0, 0, [0]]]] : [];
    }

    const low: Version = [M, mi ?? 0, p ?? 0, pre];
    const upper = (v: Version): Comparator => ["<", [v[0], v[1], v[2], [0]]];

    if (op === "^") {
        if (M > 0 || mi === null) {
            return [[">=", low], upper([M + 1, 0, 0, []])];
        }

        if (mi > 0 || p === null) {
            return [[">=", low], upper([0, mi + 1, 0, []])];
        }

        return [[">=", low], upper([0, 0, p + 1, []])];
    }

    if (op === "~") {
        return [[">=", low], upper(mi === null ? [M + 1, 0, 0, []] : [M, mi + 1, 0, []])];
    }

    const next: Version | null = mi === null ? [M + 1, 0, 0, []] : p === null ? [M, mi + 1, 0, []] : null;

    if (op === "" || op === "=") {
        return next ? [[">=", low], upper(next)] : [["=", low]];
    }

    if (op === ">") {
        return next ? [[">=", next]] : [[">", low]];
    }

    if (op === "<=") {
        return next ? [upper(next)] : [["<=", low]];
    }

    if (op === "<") {
        return [["<", next ? [low[0], low[1], low[2], [0]] : low]];
    }

    return [[">=", low]];
}

function test(v: Version, [op, c]: Comparator): boolean {
    const r = compare(v, c);
    return op === "=" ? r === 0 : op === ">" ? r > 0 : op === ">=" ? r >= 0 : op === "<" ? r < 0 : r <= 0;
}

/**
 * Checks the version against the range. Supports ^, ~, >=, >, <=, <, =, x-ranges,
 * a space as AND and || as OR. A prerelease version matches only the comparators with
 * a prerelease of the same major.minor.patch, as npm does, unless includePrerelease is set.
 * @example
 * satisfies("1.2.3", "^1.0.0 || ^2.0.0"); // true
 * satisfies("1.0.0-rc.49", ">=1.0.0-rc.9"); // true
 * @param {string} version - Version.
 * @param {string} range - Range.
 * @param {boolean} [includePrerelease=false] - Prerelease versions match any range.
 * @returns {boolean} -
 */
export function satisfies(version: string, range: string, includePrerelease: boolean = false): boolean {
    const v = parseVersion(version);
    if (!v) return false;
    return range.split("||").some((set) => {
        const comparators: Comparator[] = [];
        for (const token of set
            .trim()
            .replace(/(\^|~|>=|<=|>|<|=)\s+/g, "$1")
            .split(/\s+/)) {
            if (!token) continue;

            const m = /^(\^|~|>=|<=|>|<|=)?(.*)$/.exec(token)!;
            const c = desugar(m[1] || "", m[2]);

            if (!c) return false;

            comparators.push(...c);
        }

        if (!comparators.every((c) => test(v, c))) {
            return false;
        }

        if (!v[3].length || includePrerelease) {
            return true;
        }

        return comparators.some(([, c]) => c[3].length && c[0] === v[0] && c[1] === v[1] && c[2] === v[2]);
    });
}
