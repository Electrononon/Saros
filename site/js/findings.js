// The findings page: the chart of how often each way of choosing a spot got a clear sky,
// and the "About the data" box.

const YEARS = 30;
const PLACES = {
    "1999-08-11": "Europe to India",
    "2001-06-21": "Southern Africa",
    "2006-03-29": "Africa to Russia",
    "2008-08-01": "Arctic to China",
    "2009-07-22": "India to the Pacific",
    "2017-08-21": "United States",
    "2020-12-14": "Chile and Argentina",
    "2024-04-08": "North America",
    "2027-08-02": "North Africa and Arabia",
    "2028-07-22": "Australia and New Zealand",
};

// Count the clear years for each path, with the biggest difference first
function countClearYears(tests) {
    const paths = Object.keys(PLACES).map(date => {
        const rows = tests.filter(test => test.eclipse_date === date);
        return {
            date,
            history: rows.filter(test => test.history_sky === "clear").length,
            longest: rows.filter(test => test.longest_sky === "clear").length,
        };
    });
    return paths.sort((a, b) => (b.history - b.longest) - (a.history - a.longest));
}

// Make an element that sits at a number of years along the chart
function makeMark(tag, className, years, text = "") {
    const mark = document.createElement(tag);
    mark.className = className;
    mark.textContent = text;
    mark.style.left = `${years / YEARS * 100}%`;
    return mark;
}

// Make one row of the chart: the path's name, then a dot for each way of choosing
function makeRow({ date, history, longest }) {
    const row = document.createElement("div");
    row.className = "chart-row";

    const name = document.createElement("span");
    const year = document.createElement("strong");
    year.textContent = date.slice(0, 4);
    name.append(year, ` ${PLACES[date]}`);

    const line = document.createElement("div");
    line.className = "chart-line";
    line.setAttribute("role", "img");
    line.setAttribute("aria-label", `Clearest past ${history} years, longest totality ${longest} years`);

    if (history === longest) {
        line.append(makeMark("i", "dot tie", history), makeMark("b", "before", history, history));
    } else {
        // Past clouds never did worse, so its dot is always the one on the right
        const gap = makeMark("span", "gap", longest);
        gap.style.width = `${(history - longest) / YEARS * 100}%`;
        line.append(
            gap,
            makeMark("i", "dot longest", longest),
            makeMark("b", "before", longest, longest),
            makeMark("i", "dot history", history),
            makeMark("b", "after", history, history),
        );
    }
    row.append(name, line);
    return row;
}

async function showChart() {
    const response = await fetch("data/tests.json");
    if (!response.ok) {
        throw new Error("Could not load tests.json");
    }
    const tests = await response.json();
    document.getElementById("chart").append(...countClearYears(tests).map(makeRow));
}

showChart().catch(error => {
    console.error(error);
    document.getElementById("chart").textContent = "The chart couldn't load. Please refresh the page.";
});

// Copy the "About the data" box from the main page, so its text is only written once
async function addAboutBox() {
    const response = await fetch("index.html");
    if (!response.ok) {
        throw new Error("Could not load index.html");
    }
    const mainPage = new DOMParser().parseFromString(await response.text(), "text/html");
    const about = document.importNode(mainPage.getElementById("about"), true);
    document.body.append(about);

    document.getElementById("close-about").addEventListener("click", () => about.close());
    document.getElementById("open-about").addEventListener("click", event => {
        event.preventDefault();
        about.showModal();
    });
}

// If this fails, the link still works by going to the main page
addAboutBox().catch(error => console.error(error));
