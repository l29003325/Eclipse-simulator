var gl, canvas, program;

var earthMesh = null;
var moonMesh  = null;
var sunMesh   = null;

var aPosition, aNormal, aTexCoord;
var uModel, uView, uProj;
var uColor, uTexture, uUseTexture, uEmissive, uSpecular;
var uSunPos, uEyePos, uOccCenter, uOccRadius;

var earthTex = null, moonTex = null, sunTex = null;
var earthImage = null, moonImage = null, sunImage = null;

var earthHeightData = null;
var moonHeightData  = null;

var hScaleEarth = 0.08;
var hScaleMoon  = 0.06;
var pending = 5;

var R_SUN = 3.5, R_EARTH = 1.0, R_MOON = 0.27;
var D_ES = 32.0;
var D_EM = 6.5;
var MOON_INCL = 5.14;

var T_EARTH_ORBIT = 365.25;
var T_MOON_ORBIT  = 27.32;
var T_EARTH_SPIN  = 1.0;

var simDay = 0.0;
var isPlaying = true;
var speedValue = 15;
var lastTime = 0;

var earthOrbitAngle = 0.0;
var moonOrbitAngle  = 0.0;
var earthSpin       = 0.0;

var camMode = 0;

window.onload = function init() {
    canvas = document.getElementById("gl-canvas");
    gl = WebGLUtils.setupWebGL(canvas);
    if (!gl) { alert("WebGL isn't available"); return; }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.enable(gl.DEPTH_TEST);

    program = initShaders(gl, "vertex-shader", "fragment-shader");
    gl.useProgram(program);

    setupAttributesAndUniforms();
    setupUI();

    loadHeightMap("heightmap.jpg",      function (data) { earthHeightData = data; imageReady(); });
    loadColorImage("earth.jpg",         function (img)  { earthImage = img;       imageReady(); });
    loadHeightMap("moon_heightmap.jpg", function (data) { moonHeightData = data;  imageReady(); });
    loadColorImage("moon.jpg",          function (img)  { moonImage = img;        imageReady(); });
    loadColorImage("sun.jpg",           function (img)  { sunImage = img;         imageReady(); });
};

function imageReady() {
    pending--;
    if (pending > 0) return;

    earthMesh = createSphereMesh(90, 180, earthHeightData, hScaleEarth);
    moonMesh  = createSphereMesh(90, 180, moonHeightData,  hScaleMoon);
    sunMesh   = createSphereMesh(48, 96,  null,            0.0);

    earthTex = earthImage ? configureTexture(earthImage) : createFallbackEarthTexture();
    moonTex  = moonImage  ? configureTexture(moonImage)  : createFallbackMoonTexture();
    sunTex   = sunImage   ? configureTexture(sunImage)   : null;

    lastTime = performance.now();
    render();
}

function loadHeightMap(src, callback) {
    var image = new Image();
    image.onload = function () {
        var c = document.createElement("canvas");
        c.width = image.width;
        c.height = image.height;
        var ctx = c.getContext("2d");
        ctx.drawImage(image, 0, 0);
        callback({
            data: ctx.getImageData(0, 0, c.width, c.height).data,
            w: c.width,
            h: c.height
        });
    };
    image.onerror = function () {
        callback(null);
    };
    image.src = src;
}

function loadColorImage(src, callback) {
    var image = new Image();
    image.onload = function () { callback(image); };
    image.onerror = function () { callback(null); };
    image.src = src;
}

function isPowerOfTwo(value) {
    return (value & (value - 1)) === 0;
}

function configureTexture(image) {
    var texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);

    if (isPowerOfTwo(image.width) && isPowerOfTwo(image.height)) {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
}

function getHeight(hMap, lat, lon) {
    if (!hMap || !hMap.data) return 0.0;
    var x = Math.min(hMap.w - 1, Math.floor((lon + 180) / 360 * hMap.w));
    var y = Math.min(hMap.h - 1, Math.floor((90 - lat) / 180 * hMap.h));
    return hMap.data[4 * (y * hMap.w + x)] / 255.0;
}

function createSphereMesh(latN, lonN, hMap, hScale) {
    var points = [];
    var texCoords = [];
    var indices = [];
    var useHeight = (hMap !== null);

    for (var i = 0; i <= latN; i++) {
        var lat = 90 - 180 * i / latN;
        var phi = radians(90 - lat);
        var h0 = 0.0;

        for (var j = 0; j <= lonN; j++) {
            var lon = -180 + 360 * j / lonN;
            var th = radians(lon);

            var r = 1.0;
            if (useHeight) {
                var h = getHeight(hMap, lat, lon);
                if (j === 0) h0 = h;
                if (j === lonN) h = h0;
                if (i === 0 || i === latN) h = getHeight(hMap, lat, 0);
                r = 1.0 + hScale * h;
            }

            points.push(vec3(
                r * Math.sin(phi) * Math.sin(th),
                r * Math.cos(phi),
                r * Math.sin(phi) * Math.cos(th)
            ));
            texCoords.push(vec2(j / lonN, 1.0 - i / latN));
        }
    }

    for (var i = 0; i < latN; i++) {
        for (var j = 0; j < lonN; j++) {
            var a = i * (lonN + 1) + j;
            var b = a + lonN + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }

    var normals = useHeight ? computeNormals(points, indices, latN, lonN) : points.slice();

    var vBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(points), gl.STATIC_DRAW);

    var nBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, nBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(normals), gl.STATIC_DRAW);

    var tBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(texCoords), gl.STATIC_DRAW);

    var iBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    return {
        vBuffer: vBuffer,
        nBuffer: nBuffer,
        tBuffer: tBuffer,
        iBuffer: iBuffer,
        indexCount: indices.length
    };
}

function computeNormals(points, indices, latN, lonN) {
    var acc = [];
    for (var v = 0; v < points.length; v++) acc.push(vec3(0, 0, 0));

    for (var t = 0; t < indices.length; t += 3) {
        var i0 = indices[t];
        var i1 = indices[t + 1];
        var i2 = indices[t + 2];
        var fn = cross(subtract(points[i1], points[i0]),
                       subtract(points[i2], points[i0]));
        acc[i0] = add(acc[i0], fn);
        acc[i1] = add(acc[i1], fn);
        acc[i2] = add(acc[i2], fn);
    }

    for (var i = 0; i <= latN; i++) {
        var row = i * (lonN + 1);
        if (i === 0 || i === latN) {
            var s = vec3(0, 0, 0);
            for (var j = 0; j <= lonN; j++) s = add(s, acc[row + j]);
            for (var j = 0; j <= lonN; j++) acc[row + j] = s;
        } else {
            var s2 = add(acc[row], acc[row + lonN]);
            acc[row] = s2;
            acc[row + lonN] = s2;
        }
    }

    var normals = [];
    for (var v = 0; v < acc.length; v++) {
        normals.push(normalize(acc[v]));
    }
    return normals;
}

function createFallbackEarthTexture() {
    var c = document.createElement("canvas");
    c.width = 256; c.height = 128;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#184e9e";
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = "#2e8b57";
    var continents = [[40, 35, 35, 25], [60, 65, 25, 35], [120, 30, 45, 25], [135, 60, 30, 35], [190, 40, 40, 30]];
    for (var i = 0; i < continents.length; i++) {
        ctx.beginPath();
        ctx.ellipse(continents[i][0], continents[i][1], continents[i][2], continents[i][3], 0.2, 0, Math.PI * 2);
        ctx.fill();
    }
    return configureTexture(c);
}

function createFallbackMoonTexture() {
    var c = document.createElement("canvas");
    c.width = 256; c.height = 128;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#9a9a9a";
    ctx.fillRect(0, 0, 256, 128);
    for (var k = 0; k < 65; k++) {
        var cx = (k * 73) % 256;
        var cy = (k * 41) % 128;
        var cr = 3 + (k % 9);
        ctx.fillStyle = (k % 2 === 0) ? "#7a7a7a" : "#b0b0b0";
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.fill();
    }
    return configureTexture(c);
}

function setupAttributesAndUniforms() {
    aPosition = gl.getAttribLocation(program, "vPosition");
    aNormal   = gl.getAttribLocation(program, "vNormal");
    aTexCoord = gl.getAttribLocation(program, "vTexCoord");

    gl.enableVertexAttribArray(aPosition);
    gl.enableVertexAttribArray(aNormal);
    gl.enableVertexAttribArray(aTexCoord);

    uModel      = gl.getUniformLocation(program, "modelMatrix");
    uView       = gl.getUniformLocation(program, "viewMatrix");
    uProj       = gl.getUniformLocation(program, "projectionMatrix");
    uColor      = gl.getUniformLocation(program, "uColor");
    uTexture    = gl.getUniformLocation(program, "uTexture");
    uUseTexture = gl.getUniformLocation(program, "uUseTexture");
    uEmissive   = gl.getUniformLocation(program, "uEmissive");
    uSpecular   = gl.getUniformLocation(program, "uSpecular");
    uSunPos     = gl.getUniformLocation(program, "uSunPos");
    uEyePos     = gl.getUniformLocation(program, "uEyePos");
    uOccCenter  = gl.getUniformLocation(program, "uOccCenter");
    uOccRadius  = gl.getUniformLocation(program, "uOccRadius");

    var proj = perspective(45, canvas.width / canvas.height, 0.1, 250.0);
    gl.uniformMatrix4fv(uProj, false, flatten(proj));
    gl.uniform1i(uTexture, 0);
}

function setupUI() {
    document.getElementById("resetButton").onclick = function () {
        simDay = 0.0;
        camMode = 0;
    };

    document.getElementById("solarButton").onclick = function () {
        jumpToEclipse(true);
    };

    document.getElementById("lunarButton").onclick = function () {
        jumpToEclipse(false);
    };

    var stopBtn = document.getElementById("stopButton");
    stopBtn.onclick = function () {
        isPlaying = !isPlaying;
        stopBtn.textContent = isPlaying ? "Stop" : "Start";
    };

    var slider = document.getElementById("speedSlider");
    var label  = document.getElementById("speedLabel");
    label.textContent = speedValue;
    slider.oninput = function () {
        speedValue = parseInt(slider.value, 10);
        label.textContent = speedValue;
    };
}

function jumpToEclipse(isSolar) {
    var halfYear = T_EARTH_ORBIT / 2.0;
    var n = Math.floor(simDay / halfYear) + 1;
    var targetDay = n * halfYear;

    var eAngle = (360.0 * targetDay / T_EARTH_ORBIT) % 360.0;
    var desiredMoonAngle = isSolar ? (eAngle + 180.0) : eAngle;
    var currentMoonAngle = (360.0 * targetDay / T_MOON_ORBIT) % 360.0;

    var diff = ((desiredMoonAngle - currentMoonAngle) % 360.0 + 360.0) % 360.0;
    if (diff > 180.0) diff -= 360.0;

    targetDay += diff / (360.0 / T_MOON_ORBIT);
    simDay = targetDay;

    camMode = isSolar ? 2 : 1;
}

function S(r) { return scalem(r, r, r); }

function updateTime() {
    var now = performance.now();
    var dt = (now - lastTime) / 1000.0;
    lastTime = now;
    if (dt > 0.1) dt = 0.1;

    if (isPlaying && speedValue > 0) {
        var daysPerSec = speedValue * 0.125;
        simDay += daysPerSec * dt;
    }

    earthOrbitAngle = 360.0 * simDay / T_EARTH_ORBIT;
    moonOrbitAngle  = 360.0 * simDay / T_MOON_ORBIT;
    earthSpin       = 360.0 * simDay / T_EARTH_SPIN;
}

function setCamera(earthPos, moonPos) {
    var eye, at;
    var up = vec3(0.0, 1.0, 0.0);

    if (camMode === 0) {
        eye = vec3(0.0, 42.0, 68.0);
        at  = vec3(0.0, 0.0, 0.0);
    } else if (camMode === 1) {
        var dirToMoon = normalize(subtract(moonPos, earthPos));
        eye = subtract(moonPos, scale(R_MOON * 4.5, dirToMoon));
        eye[1] += 0.2;
        at  = moonPos;
    } else {
        var dirToEarth = normalize(subtract(earthPos, moonPos));
        eye = subtract(moonPos, scale(R_MOON * 4.5, dirToEarth));
        eye[1] += 0.4;
        at  = earthPos;
    }

    gl.uniform3fv(uEyePos, flatten(eye));
    gl.uniformMatrix4fv(uView, false, flatten(lookAt(eye, at, up)));
}

function bindMesh(mesh) {
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vBuffer);
    gl.vertexAttribPointer(aPosition, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.nBuffer);
    gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.tBuffer);
    gl.vertexAttribPointer(aTexCoord, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.iBuffer);
}

function drawBody(mesh, modelMatrix, opts) {
    bindMesh(mesh);

    gl.uniformMatrix4fv(uModel, false, flatten(modelMatrix));
    gl.uniform4fv(uColor, flatten(opts.color || vec4(1, 1, 1, 1)));
    gl.uniform1f(uEmissive, opts.emissive ? 1.0 : 0.0);
    gl.uniform1f(uSpecular, opts.specular || 0.0);

    if (opts.texture) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, opts.texture);
        gl.uniform1f(uUseTexture, 1.0);
    } else {
        gl.uniform1f(uUseTexture, 0.0);
    }

    if (opts.occCenter && opts.occRadius > 0) {
        gl.uniform3fv(uOccCenter, flatten(opts.occCenter));
        gl.uniform1f(uOccRadius, opts.occRadius);
    } else {
        gl.uniform1f(uOccRadius, 0.0);
    }

    gl.drawElements(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_SHORT, 0);
}

function render() {
    updateTime();

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    var sunPos = vec3(0.0, 0.0, 0.0);
    gl.uniform3fv(uSunPos, flatten(sunPos));

    var earthOrbit = mult(rotateY(earthOrbitAngle), translate(D_ES, 0.0, 0.0));
    var earthPos   = vec3(earthOrbit[0][3], earthOrbit[1][3], earthOrbit[2][3]);
    var earthFrame = translate(earthPos[0], earthPos[1], earthPos[2]);

    var moonFrame  = mult(earthFrame,
                     mult(rotateZ(MOON_INCL),
                     mult(rotateY(moonOrbitAngle),
                          translate(D_EM, 0.0, 0.0))));
    var moonPos    = vec3(moonFrame[0][3], moonFrame[1][3], moonFrame[2][3]);

    setCamera(earthPos, moonPos);

    drawBody(sunMesh, S(R_SUN), {
        texture: sunTex,
        color: vec4(1.0, 0.88, 0.25, 1.0),
        emissive: true
    });

    drawBody(earthMesh, mult(earthFrame, mult(rotateY(earthSpin), S(R_EARTH))), {
        texture: earthTex,
        specular: 0.35,
        occCenter: moonPos,
        occRadius: R_MOON
    });

    drawBody(moonMesh, mult(moonFrame, S(R_MOON)), {
        texture: moonTex,
        specular: 0.05,
        occCenter: earthPos,
        occRadius: R_EARTH
    });

    requestAnimFrame(render);
}