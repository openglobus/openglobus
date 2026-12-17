import { Mat4 } from '../../src/math/Mat4';
import { Quat, quat } from '../../src/math/Quat';
import { Vec3 } from '../../src/math/Vec3';
import { RADIANS, DEGREES, random } from '../../src/math';

describe('Quat class', () => {
    test('methods', () => {
        const item = new Quat(1, 1, 2, 3);
        quat(1, 2, 3, 4);
        expect(item).toBeTruthy();
        expect(item.isZero()).toBe(false);
        expect(item.clear()).toBeTruthy();
        expect(item.copy(new Quat())).toBeTruthy();
        expect(item.setIdentity()).toBeTruthy();
        expect(item.add(new Quat())).toBeTruthy();
        expect(item.sub(2)).toBeTruthy();
        expect(item.scale(2)).toBeTruthy();
        expect(item.scaleTo(2)).toBeTruthy();
        expect(item.toVec()).toBeTruthy();
        expect(item.setFromSphericalCoords(1, 1, 1)).toBeTruthy();
        expect(item.setLookRotation(new Vec3(), new Vec3())).toBeTruthy();
        expect(item.setFromAxisAngle(new Vec3(), 3)).toBeTruthy();
        expect(item.getAxisAngle()).toBeTruthy();
        expect(item.setFromEulerAngles(1, 1, 1)).toBeTruthy();
        expect(item.getEulerAngles()).toBeTruthy();
        expect(item.setFromMatrix4(new Mat4())).toBeTruthy();
        expect(item.getMat4(new Mat4())).toBeTruthy();
        expect(item.getMat3()).toBeTruthy();
        expect(item.mulVec3(new Vec3())).toBeTruthy();
        expect(item.mul(new Quat())).toBeTruthy();
        expect(item.mulA(new Quat())).toBeTruthy();
        expect(item.conjugate()).toBeTruthy();
        expect(item.inverse()).toBeTruthy();
        expect(item.magnitude()).toBeFalsy();
        expect(item.magnitude2()).toBeFalsy();
        expect(item.dot(new Quat())).toBeFalsy();
        expect(item.isEqual(new Quat())).toBe(false);
        expect(item.slerp(new Quat(), 3)).toBeTruthy();
        expect(item.getRoll(true)).toBeFalsy();
        expect(item.getPitch(true)).toBeFalsy();
        expect(item.getYaw(true)).toBeFalsy();
    });

    test('static methods', () => {
        expect(Quat.IDENTITY).toBeTruthy();
        const rota = Quat.xRotation(0.3);
        expect(rota.x > 0).toBe(true);
        expect(Quat.yRotation(1)).toBeTruthy();
        expect(Quat.zRotation(1)).toBeTruthy();
        const vect3 = new Vec3();
        expect(Quat.axisAngleToQuat(vect3)).toBeTruthy();
        expect(Quat.axisAngleToQuat(new Vec3(), new Vec3())).toBeTruthy();
        expect(Quat.getLookRotation(new Vec3(), new Vec3())).toBeTruthy();
        expect(Quat.getLookAtSourceDest(new Vec3(), new Vec3())).toBeTruthy();
        expect(Quat.getRotationBetweenVectors(new Vec3(), new Vec3())).toBeTruthy();
        expect(Quat.getRotationBetweenVectorsRes(new Vec3(), new Vec3(), new Quat())).toBeTruthy();
        expect(Quat.getRotationBetweenVectorsUp(new Vec3(), new Vec3(), new Vec3())).toBeTruthy();
    });

    test('Remove conjugation', () => {

        for (let i = 0; i < 10000; i++) {

            let pitch = random(-180, 180),
                yaw = random(-180, 180),
                roll = random(-180, 180);

            let pitchYawRoll = [pitch * RADIANS, yaw * RADIANS, roll * RADIANS];

            //const qRot = Quat.setFromEulerAngles(pitchYawRoll[0], pitchYawRoll[1], pitchYawRoll[2]);

            let qp = Quat.xRotation(pitch);
            let qy = Quat.yRotation(-yaw);
            let qr = Quat.zRotation(roll);

            let qRot = qy.mul(qp).mul(qr);

            qp = Quat.xRotation(-pitch);
            qy = Quat.yRotation(yaw);
            qr = Quat.zRotation(-roll);

            let qRotNew = qr.mul(qp).mul(qy).conjugate();

            //let outPitchYawRoll = qRot.getEulerAngles().map(v => v * DEGREES);

            expect([
                qRot.x.toFixed(7),
                qRot.y.toFixed(7),
                qRot.z.toFixed(7),
                qRot.w.toFixed(7)
            ])
                .toStrictEqual([
                    qRotNew.x.toFixed(7),
                    qRotNew.y.toFixed(7),
                    qRotNew.z.toFixed(7),
                    qRotNew.w.toFixed(7)
                ]);
        }
    });

    test('Euler angles', () => {


        let pitch = 77,
            yaw = 120,
            roll = -2;

        let pitchYawRoll = [pitch * RADIANS, yaw * RADIANS, roll * RADIANS];

        let qRot = new Quat();

        qRot.setPitchYawRoll(pitchYawRoll[0], pitchYawRoll[1], pitchYawRoll[2]);

        let outPitchYawRoll = [
            qRot.getPitch(),
            qRot.getYaw(),
            qRot.getRoll()
        ];

        expect([
            Math.sin(pitchYawRoll[0]).toFixed(7),
            Math.sin(pitchYawRoll[1]).toFixed(7),
            Math.sin(pitchYawRoll[2]).toFixed(7)
        ]).toStrictEqual([
            Math.sin(outPitchYawRoll[0]).toFixed(7),
            Math.sin(outPitchYawRoll[1]).toFixed(7),
            Math.sin(outPitchYawRoll[2]).toFixed(7)
        ]);
    });

    test('dot includes w, so isEqual matches identical rotations', () => {
        const id = new Quat(0, 0, 0, 1);
        expect(id.dot(id)).toBe(1);
        expect(id.isEqual(id.clone())).toBe(true);

        const r = Quat.axisAngleToQuat(new Vec3(0, 0, 1), Math.PI / 3);
        expect(r.dot(r)).toBeCloseTo(1, 12);
        expect(r.isEqual(r.clone())).toBe(true);
        expect(r.isEqual(id)).toBe(false);

        expect(new Quat(1, 2, 3, 4).dot(new Quat(5, 6, 7, 8))).toBe(70);
    });
});

describe('Quat getRotationBetweenVectors', () => {
    test('rotates a vector onto its exact opposite', () => {
        for (const u of [Vec3.UNIT_X, Vec3.UNIT_Z, new Vec3(1, 2, 3).normal()]) {
            const v = u.negateTo();
            const q = Quat.getRotationBetweenVectors(u, v);
            const qRes = Quat.getRotationBetweenVectorsRes(u, v, new Quat());

            for (const r of [q.mulVec3(u), qRes.mulVec3(u)]) {
                expect(r.x).toBeCloseTo(v.x, 12);
                expect(r.y).toBeCloseTo(v.y, 12);
                expect(r.z).toBeCloseTo(v.z, 12);
            }
        }
    });

    test('getRotationBetweenVectorsExt rotates by the angle between vectors that are not unit length', () => {
        const cases = [
            [new Vec3(2, 0, 0), new Vec3(0, 1, 0)],
            [new Vec3(0, 0, 5), new Vec3(3, 0, 3)],
            [new Vec3(1, 2, 3), new Vec3(-4, 0.5, 2)]
        ];
        for (const [u, v] of cases) {
            const q = Quat.getRotationBetweenVectorsExt(u, v);
            const r = q.mulVec3(u.getNormal());
            const n = v.getNormal();
            expect(r.x).toBeCloseTo(n.x, 12);
            expect(r.y).toBeCloseTo(n.y, 12);
            expect(r.z).toBeCloseTo(n.z, 12);
        }
    });
});

describe('Quat spherical coordinates', () => {
    test('setFromSphericalCoords uses a unit rotation axis', () => {
        const q = new Quat().setFromSphericalCoords(0, 0, Math.PI / 2);
        expect(q.x).toBeCloseTo(0, 12);
        expect(q.y).toBeCloseTo(0, 12);
        expect(q.z).toBeCloseTo(Math.SQRT1_2, 12);
        expect(q.w).toBeCloseTo(Math.SQRT1_2, 12);
    });

    test('getSphericalCoords returns a negative longitude wrapped in radians', () => {
        const q = Quat.axisAngleToQuat(new Vec3(-1, 0, 0), Math.PI / 2);
        expect(q.getSphericalCoords().lon).toBeCloseTo((3 * Math.PI) / 2, 12);
    });

    test('getSphericalCoords returns the lat, lon and angle setFromSphericalCoords was given', () => {
        for (const [lat, lon, angle] of [
            [0.3, 1.2, 0.8],
            [-0.7, 4.0, 2.5],
            [1.1, 0.1, Math.PI / 3]
        ]) {
            const c = new Quat().setFromSphericalCoords(lat, lon, angle).getSphericalCoords();
            expect(c.lat).toBeCloseTo(lat, 12);
            expect(c.lon).toBeCloseTo(lon, 12);
            expect(c.alpha).toBeCloseTo(angle, 12);
        }
    });

    test('getEulerAngles returns a pitch of pi/2, not NaN, at 90 degrees', () => {
        const e = new Quat().setFromEulerAngles(Math.PI / 2, 0.5, 0.1).getEulerAngles();
        expect(e.pitch).toBeCloseTo(Math.PI / 2, 12);
    });

    test('getEulerAngles is the inverse of setFromEulerAngles', () => {
        for (let pitch = -85; pitch <= 85; pitch += 17) {
            for (let yaw = -175; yaw <= 180; yaw += 35) {
                for (let roll = -175; roll <= 180; roll += 35) {
                    const e = new Quat()
                        .setFromEulerAngles(pitch * RADIANS, yaw * RADIANS, roll * RADIANS)
                        .getEulerAngles();
                    expect(e.pitch).toBeCloseTo(pitch * RADIANS, 12);
                    expect(e.yaw).toBeCloseTo(yaw * RADIANS, 12);
                    expect(e.roll).toBeCloseTo(roll * RADIANS, 12);
                }
            }
        }
    });

    test('setFromEulerAngles rotates roll around X, pitch around Y and yaw around Z', () => {
        const angle = 0.3;
        for (const [q, axis] of [
            [new Quat().setFromEulerAngles(0, 0, angle), Quat.xRotation(angle)],
            [new Quat().setFromEulerAngles(angle, 0, 0), Quat.yRotation(angle)],
            [new Quat().setFromEulerAngles(0, angle, 0), Quat.zRotation(angle)]
        ]) {
            expect(q.x).toBeCloseTo(axis.x, 12);
            expect(q.y).toBeCloseTo(axis.y, 12);
            expect(q.z).toBeCloseTo(axis.z, 12);
            expect(q.w).toBeCloseTo(axis.w, 12);
        }
    });

    test('getSphericalCoords does not return NaN for an axis at a pole', () => {
        const q = new Quat(0, Math.sin(0.5) * (1 + 1e-15), 0, Math.cos(0.5));
        const c = q.getSphericalCoords();
        expect(c.lat).toBeCloseTo(Math.PI / 2, 6);
        expect(Number.isNaN(c.alpha)).toBe(false);
    });
});

describe('Quat.getLookAtSourceDest', () => {
    test('leaves the destination point unchanged', () => {
        const source = new Vec3(1, 2, 3);
        const dest = new Vec3(4, -2, 8);

        const q1 = Quat.getLookAtSourceDest(source, dest);
        expect([dest.x, dest.y, dest.z]).toEqual([4, -2, 8]);
        expect([source.x, source.y, source.z]).toEqual([1, 2, 3]);

        const q2 = Quat.getLookAtSourceDest(source, dest);
        expect([q2.x, q2.y, q2.z, q2.w]).toEqual([q1.x, q1.y, q1.z, q1.w]);
    });
});
