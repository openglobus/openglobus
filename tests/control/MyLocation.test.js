import { MyLocation } from "../../src/control/MyLocation";

let getCurrentPosition;

function setGeolocation(value) {
    Object.defineProperty(navigator, "geolocation", { value, configurable: true });
}

function createControl({ altitude = 1e7, ground = 200, options } = {}) {
    const container = document.createElement("div");
    const planet = {
        camera: { getAltitude: () => altitude },
        getHeightAboveELL: vi.fn(async () => ground),
        flyLonLat: vi.fn()
    };
    const control = new MyLocation(options);
    control.planet = planet;
    control.addTo({ controls: {}, isInitialized: () => true, topRightContainer: () => container });
    return { control, planet, container, button: container.querySelector(".og-mylocation-button") };
}

function answer(longitude, latitude, call = 0) {
    getCurrentPosition.mock.calls[call][0]({ coords: { longitude, latitude } });
}

const flush = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
    getCurrentPosition = vi.fn();
    setGeolocation({ getCurrentPosition });
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
    delete navigator.geolocation;
});

test("requests the position only by a click and flies to it", async () => {
    const { planet, button } = createControl();
    expect(getCurrentPosition).not.toHaveBeenCalled();

    button.click();
    expect(button.classList.contains("og-mylocation-button__pending")).toBe(true);

    answer(10, 20);
    await flush();
    expect(button.classList.contains("og-mylocation-button__pending")).toBe(false);
    expect(planet.flyLonLat).toHaveBeenCalledTimes(1);
    expect(planet.flyLonLat.mock.calls[0][0]).toMatchObject({ lon: 10, lat: 20, height: 5200 });
});

test("a camera lower than maxAltitude keeps its altitude over the terrain", async () => {
    const { planet, button } = createControl({ altitude: 700, ground: 3000, options: { maxAltitude: 1000 } });
    button.click();
    answer(10, 20);
    await flush();
    expect(planet.flyLonLat.mock.calls[0][0].height).toBe(3700);
});

test("ignores clicks while the position is requested", () => {
    const { button } = createControl();
    button.click();
    button.click();
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
});

test("shows an error in the title and can be clicked again", async () => {
    const { planet, button } = createControl();
    button.click();
    getCurrentPosition.mock.calls[0][1]({ code: 1, message: "User denied Geolocation" });
    expect(button.title).toBe("My location: User denied Geolocation");
    expect(planet.flyLonLat).not.toHaveBeenCalled();

    button.click();
    answer(10, 20, 1);
    await flush();
    expect(button.title).toBe("My location");
    expect(planet.flyLonLat).toHaveBeenCalledTimes(1);
});

test("shows an error when geolocation is not supported", () => {
    setGeolocation(undefined);
    const { button } = createControl();
    button.click();
    expect(button.title).toBe("My location: geolocation is not supported");
});

test("does not fly after the control is removed", async () => {
    const first = createControl();
    first.button.click();
    first.control.remove();
    answer(10, 20);

    const second = createControl();
    second.button.click();
    answer(10, 20, 1);
    second.control.remove();

    await flush();
    expect(first.container.children.length).toBe(0);
    expect(first.planet.flyLonLat).not.toHaveBeenCalled();
    expect(second.planet.flyLonLat).not.toHaveBeenCalled();
});
