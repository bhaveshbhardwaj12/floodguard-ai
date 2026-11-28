let floodChartInstance = null;

// Smooth Count-Up Number Animation
function animateValue(element, start, end, duration, decimals = 0, suffix = '') {
    if (!element) return;
    let startTimestamp = null;
    const step = (timestamp) => {
        if (!startTimestamp) startTimestamp = timestamp;
        const progress = Math.min((timestamp - startTimestamp) / duration, 1);
        // Ease-out curve for smooth deceleration
        const easeOut = 1 - Math.pow(1 - progress, 3);
        const current = start + easeOut * (end - start);
        element.innerText = current.toFixed(decimals) + suffix;
        if (progress < 1) {
            window.requestAnimationFrame(step);
        } else {
            element.innerText = end.toFixed(decimals) + suffix;
        }
    };
    window.requestAnimationFrame(step);
}

// Use Browser Geolocation ("Locate" button)
function getUserLocation() {
    if (!navigator.geolocation) {
        alert("Geolocation is not supported by your browser.");
        return;
    }

    const loader = document.getElementById('loader');
    const resultsSection = document.getElementById('resultsSection');
    loader.classList.remove('hidden');
    resultsSection.classList.add('hidden');

    navigator.geolocation.getCurrentPosition(
        async (position) => {
            const latitude = position.coords.latitude;
            const longitude = position.coords.longitude;

            try {
                const revUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`;
                const revResponse = await fetch(revUrl, {
                    headers: { 'User-Agent': 'HydroGuardFloodPredictor/2.0' }
                });
                const revData = await revResponse.json();
                const addr = revData.address || {};
                const placeName = addr.village || addr.town || addr.city || addr.county || "Current Location";
                const state = addr.state || "";
                const displayName = state ? `${placeName}, ${state}` : placeName;

                document.getElementById('locationInput').value = displayName;
                await fetchForecastByCoords(displayName, latitude, longitude);
            } catch (error) {
                await fetchForecastByCoords("Current GPS Location", latitude, longitude);
            }
        },
        () => {
            loader.classList.add('hidden');
            alert("Location access denied or unavailable. Please type your city manually.");
        }
    );
}

// Search by City/Town Name
async function getWeatherData() {
    const rawInput = document.getElementById('locationInput').value.trim();
    if (!rawInput) {
        alert("Please enter a city, town, or village name.");
        return;
    }

    const loader = document.getElementById('loader');
    const resultsSection = document.getElementById('resultsSection');

    loader.classList.remove('hidden');
    resultsSection.classList.add('hidden');

    try {
        const geoUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(rawInput)}`;
        const geoResponse = await fetch(geoUrl, {
            headers: { 'User-Agent': 'HydroGuardFloodPredictor/2.0' }
        });
        const geoData = await geoResponse.json();

        if (!geoData || geoData.length === 0) {
            loader.classList.add('hidden');
            alert(`Location "${rawInput}" not found. Try checking the spelling or searching a nearby town.`);
            return;
        }

        const latitude = parseFloat(geoData[0].lat);
        const longitude = parseFloat(geoData[0].lon);
        const displayName = geoData[0].display_name.split(',').slice(0, 2).join(',');

        await fetchForecastByCoords(displayName, latitude, longitude);

    } catch (error) {
        loader.classList.add('hidden');
        console.error("Error fetching location:", error);
        alert("Unable to find location right now. Please try again.");
    }
}

// Fetch 7-Day Weather & Soil Saturation from Open-Meteo
async function fetchForecastByCoords(displayName, latitude, longitude) {
    const loader = document.getElementById('loader');
    const resultsSection = document.getElementById('resultsSection');

    try {
        const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&daily=precipitation_sum,precipitation_hours&hourly=precipitation,soil_moisture_0_to_1cm&timezone=auto`;
        const weatherResponse = await fetch(weatherUrl);
        const weatherData = await weatherResponse.json();

        loader.classList.add('hidden');
        resultsSection.classList.remove('hidden');
        displayForecast(displayName, latitude, longitude, weatherData);
    } catch (error) {
        loader.classList.add('hidden');
        console.error("Error fetching weather:", error);
        alert("Unable to fetch forecast right now. Please try again.");
    }
}

function displayForecast(locationName, lat, lon, data) {
    const container = document.getElementById('forecastContainer');
    const locationTitle = document.getElementById('locationTitle');
    const coordsTag = document.getElementById('coordsTag');
    const todayHighlight = document.getElementById('todayHighlight');
    const waveFooter = document.getElementById('waveFooter');

    locationTitle.innerText = locationName;
    coordsTag.innerText = `${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E`;
    container.innerHTML = '';

    const daily = data.daily;
    const hourly = data.hourly;

    const chartLabels = [];
    const chartRainfall = [];
    const chartRisks = [];
    let maxWeeklyRisk = 0;

    daily.time.forEach((dateStr, index) => {
        const date = new Date(dateStr);
        const weekday = index === 0 ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'short' });
        const shortDate = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

        const totalRain = daily.precipitation_sum[index] || 0;

        const dayStartIndex = index * 24;
        const hourlyRain = hourly.precipitation.slice(dayStartIndex, dayStartIndex + 24);
        const hourlySoil = hourly.soil_moisture_0_to_1cm.slice(dayStartIndex, dayStartIndex + 24);

        const maxIntensity = Math.max(...hourlyRain);
        const avgSoilMoisture = (hourlySoil.reduce((a, b) => a + b, 0) / 24) * 100;

        const riskPercentage = calculateRealRisk(totalRain, maxIntensity, avgSoilMoisture);
        if (riskPercentage > maxWeeklyRisk) maxWeeklyRisk = riskPercentage;

        chartLabels.push(`${weekday} (${shortDate})`);
        chartRainfall.push(Number(totalRain.toFixed(1)));
        chartRisks.push(riskPercentage);

        let riskClass = 'risk-low';
        let riskStatus = 'Low Risk';
        if (riskPercentage >= 60) {
            riskClass = 'risk-high';
            riskStatus = 'High Flash Flood Alert';
        } else if (riskPercentage >= 30) {
            riskClass = 'risk-medium';
            riskStatus = 'Moderate Caution';
        }

        // Spotlight Banner for Today with Count-Up Targets
        if (index === 0) {
            todayHighlight.className = `today-card ${riskClass}`;
            todayHighlight.innerHTML = `
                <div class="today-info">
                    <h4>Current 24-Hour Outlook</h4>
                    <h3 class="risk-text">${riskStatus}</h3>
                    <div class="today-metrics">
                        <span>Total Rain: <strong id="todayRainCount">0.0 mm</strong></span>
                        <span>Peak Rate: <strong id="todayPeakCount">0.0 mm/h</strong></span>
                        <span>Soil Saturation: <strong id="todaySoilCount">0%</strong></span>
                    </div>
                </div>
                <div class="today-score-box">
                    <div id="todayRiskCount" class="today-percentage risk-text">0%</div>
                    <div class="today-label">Flood Probability</div>
                </div>
            `;

            // Trigger Count-Up Animations on Spotlight Card
            animateValue(document.getElementById('todayRainCount'), 0, totalRain, 900, 1, ' mm');
            animateValue(document.getElementById('todayPeakCount'), 0, maxIntensity, 900, 1, ' mm/h');
            animateValue(document.getElementById('todaySoilCount'), 0, avgSoilMoisture, 900, 0, '%');
            animateValue(document.getElementById('todayRiskCount'), 0, riskPercentage, 1100, 0, '%');
        }

        // Day Card with Count-Up Target
        const card = document.createElement('div');
        card.className = `card ${riskClass}`;
        card.style.animationDelay = `${index * 0.06}s`;

        const cardRiskId = `cardRisk_${index}`;
        const cardRainId = `cardRain_${index}`;

        card.innerHTML = `
            <div>
                <div class="card-day">${weekday}</div>
                <div class="card-date">${shortDate}</div>
                <div class="card-stat"><span>Rain</span><strong id="${cardRainId}">0.0 mm</strong></div>
                <div class="card-stat"><span>Peak</span><strong>${maxIntensity.toFixed(1)} mm/h</strong></div>
                <div class="card-stat"><span>Soil</span><strong>${avgSoilMoisture.toFixed(0)}%</strong></div>
            </div>
            <div class="risk-meter">
                <div class="risk-meter-header">
                    <span>Risk</span>
                    <span id="${cardRiskId}" class="risk-text">0%</span>
                </div>
                <div class="progress-track">
                    <div class="progress-fill" style="width: ${Math.max(riskPercentage, 6)}%"></div>
                </div>
            </div>
        `;
        container.appendChild(card);

        // Trigger Count-Up Animations on Each Day Card
        animateValue(document.getElementById(cardRainId), 0, totalRain, 850, 1, ' mm');
        animateValue(document.getElementById(cardRiskId), 0, riskPercentage, 1000, 0, '%');
    });

    // Update Dynamic Wave Footer Height & Color based on highest weekly risk
    waveFooter.classList.remove('wave-low', 'wave-medium', 'wave-high');
    if (maxWeeklyRisk >= 60) {
        waveFooter.classList.add('wave-high');
    } else if (maxWeeklyRisk >= 30) {
        waveFooter.classList.add('wave-medium');
    } else {
        waveFooter.classList.add('wave-low');
    }

    renderTrendChart(chartLabels, chartRainfall, chartRisks);
}

function renderTrendChart(labels, rainfallData, riskData) {
    const ctx = document.getElementById('floodChart').getContext('2d');

    if (floodChartInstance) {
        floodChartInstance.destroy();
    }

    floodChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    type: 'line',
                    label: 'Flood Risk (%)',
                    data: riskData,
                    borderColor: '#f59e0b',
                    backgroundColor: 'rgba(245, 158, 11, 0.15)',
                    borderWidth: 3,
                    tension: 0.35,
                    pointBackgroundColor: '#f59e0b',
                    pointRadius: 5,
                    yAxisID: 'yRisk'
                },
                {
                    type: 'bar',
                    label: 'Total Rainfall (mm)',
                    data: rainfallData,
                    backgroundColor: 'rgba(56, 189, 248, 0.45)',
                    borderColor: '#38bdf8',
                    borderWidth: 1,
                    borderRadius: 6,
                    yAxisID: 'yRain'
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: 'index',
                intersect: false
            },
            plugins: {
                legend: {
                    labels: { color: '#f8fafc', font: { family: 'Plus Jakarta Sans' } }
                }
            },
            scales: {
                x: {
                    ticks: { color: '#94a3b8' },
                    grid: { color: 'rgba(255, 255, 255, 0.05)' }
                },
                yRisk: {
                    type: 'linear',
                    position: 'left',
                    min: 0,
                    max: 100,
                    title: { display: true, text: 'Flood Risk (%)', color: '#f59e0b' },
                    ticks: { color: '#f59e0b' },
                    grid: { color: 'rgba(255, 255, 255, 0.05)' }
                },
                yRain: {
                    type: 'linear',
                    position: 'right',
                    min: 0,
                    title: { display: true, text: 'Rainfall (mm)', color: '#38bdf8' },
                    ticks: { color: '#38bdf8' },
                    grid: { drawOnChartArea: false }
                }
            }
        }
    });
}

function calculateRealRisk(rainTotal, maxIntensity, soilMoisture) {
    let score = 0;

    if (rainTotal > 100) score += 40;
    else if (rainTotal > 50) score += 30;
    else if (rainTotal > 20) score += 15;
    else if (rainTotal > 5) score += 5;

    if (maxIntensity > 30) score += 40;
    else if (maxIntensity > 15) score += 25;
    else if (maxIntensity > 5) score += 10;

    if (soilMoisture > 40) score += 20;
    else if (soilMoisture > 25) score += 10;

    return Math.min(score, 100);
}