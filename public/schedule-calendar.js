(function () {
  const MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];


  function pad(value) {
    return String(value)
      .padStart(2, "0");
  }


  function toDateString(date) {
    return [
      date.getFullYear(),
      pad(date.getMonth() + 1),
      pad(date.getDate()),
    ].join("-");
  }


  function parseDate(value) {
    if (!value) {
      return null;
    }

    const parts =
      String(value)
        .split("-")
        .map(Number);

    if (
      parts.length !== 3
    ) {
      return null;
    }

    const date =
      new Date(
        parts[0],
        parts[1] - 1,
        parts[2]
      );

    if (
      date.getFullYear() !== parts[0] ||
      date.getMonth() !== parts[1] - 1 ||
      date.getDate() !== parts[2]
    ) {
      return null;
    }

    return date;
  }


  function createCalendarModal() {
    let overlay =
      document.getElementById(
        "scheduleCalendarOverlay"
      );


    if (overlay) {
      return overlay;
    }


    overlay =
      document.createElement(
        "div"
      );


    overlay.id =
      "scheduleCalendarOverlay";

    overlay.className =
      "schedule-calendar-overlay schedule-calendar-hidden";


    overlay.innerHTML = `
      <div
        class="schedule-calendar-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scheduleCalendarTitle"
      >

        <div class="schedule-calendar-header">

          <div class="schedule-calendar-heading">

            <span class="schedule-calendar-label">
              Defense Schedule
            </span>

            <h2 id="scheduleCalendarTitle">
              Schedule Calendar
            </h2>

            <p id="scheduleCalendarDescription">
              Green dates are available.
              Scheduled dates are unavailable.
            </p>

          </div>


          <button
            type="button"
            id="closeScheduleCalendar"
            class="schedule-calendar-close"
            aria-label="Close calendar"
          >
            ×
          </button>

        </div>


        <div class="schedule-calendar-toolbar">

          <button
            type="button"
            id="scheduleCalendarPrevious"
            class="schedule-calendar-navigation"
            aria-label="Previous month"
          >
            ‹
          </button>


          <strong
            id="scheduleCalendarMonth"
            class="schedule-calendar-month"
          ></strong>


          <button
            type="button"
            id="scheduleCalendarNext"
            class="schedule-calendar-navigation"
            aria-label="Next month"
          >
            ›
          </button>

        </div>


        <div class="schedule-calendar-weekdays">
          <span>Sun</span>
          <span>Mon</span>
          <span>Tue</span>
          <span>Wed</span>
          <span>Thu</span>
          <span>Fri</span>
          <span>Sat</span>
        </div>


        <div
          id="scheduleCalendarGrid"
          class="schedule-calendar-grid"
        ></div>


        <div class="schedule-calendar-legend">

          <div class="schedule-calendar-legend-item">
            <span
              class="
                schedule-calendar-legend-dot
                schedule-calendar-legend-available
              "
            ></span>
            Available
          </div>


          <div class="schedule-calendar-legend-item">
            <span
              class="
                schedule-calendar-legend-dot
                schedule-calendar-legend-busy
              "
            ></span>
            Scheduled
          </div>


          <div class="schedule-calendar-legend-item">
            <span
              class="
                schedule-calendar-legend-dot
                schedule-calendar-legend-past
              "
            ></span>
            Past date
          </div>

        </div>


        <div
          id="scheduleCalendarError"
          class="schedule-calendar-error"
        ></div>

      </div>
    `;


    document.body.appendChild(
      overlay
    );


    return overlay;
  }


  class ScheduleCalendar {

    constructor(options = {}) {

      this.selectable =
        options.selectable === true;


      this.rangeSelection =
        options.rangeSelection === true;


      this.excludeId =
        options.excludeId || null;


      this.onSelect =
        typeof options.onSelect ===
          "function"
          ? options.onSelect
          : null;


      this.onSelectRange =
        typeof options.onSelectRange ===
          "function"
          ? options.onSelectRange
          : null;


      this.selectedDate =
        options.selectedDate || "";


      this.selectedStartDate =
        options.selectedStartDate || "";


      this.selectedEndDate =
        options.selectedEndDate || "";


      this.pendingStartDate =
        "";


      this.overlay =
        createCalendarModal();


      this.grid =
        this.overlay.querySelector(
          "#scheduleCalendarGrid"
        );


      this.monthLabel =
        this.overlay.querySelector(
          "#scheduleCalendarMonth"
        );


      this.errorBox =
        this.overlay.querySelector(
          "#scheduleCalendarError"
        );


      this.description =
        this.overlay.querySelector(
          "#scheduleCalendarDescription"
        );


      this.currentMonth =
        new Date();

      this.currentMonth.setDate(1);


      this.bindEvents();
    }


    getExcludeId() {

      if (
        typeof this.excludeId ===
        "function"
      ) {
        return this.excludeId();
      }

      return this.excludeId;
    }


    bindEvents() {

      this.overlay
        .querySelector(
          "#closeScheduleCalendar"
        )
        .onclick =
        () => {
          this.close();
        };


      this.overlay
        .querySelector(
          "#scheduleCalendarPrevious"
        )
        .onclick =
        () => {

          this.currentMonth
            .setMonth(
              this.currentMonth
                .getMonth() - 1
            );

          this.render();
        };


      this.overlay
        .querySelector(
          "#scheduleCalendarNext"
        )
        .onclick =
        () => {

          this.currentMonth
            .setMonth(
              this.currentMonth
                .getMonth() + 1
            );

          this.render();
        };


      this.overlay.addEventListener(
        "click",
        (event) => {

          if (
            event.target ===
            this.overlay
          ) {
            this.close();
          }
        }
      );


      document.addEventListener(
        "keydown",
        (event) => {

          if (
            event.key === "Escape" &&
            !this.overlay
              .classList
              .contains(
                "schedule-calendar-hidden"
              )
          ) {
            this.close();
          }
        }
      );
    }


    async open(initialValue = "") {

      this.errorBox.textContent =
        "";


      if (this.rangeSelection) {

        const initial =
          typeof initialValue ===
            "object" &&
          initialValue !== null
            ? initialValue
            : {};


        this.selectedStartDate =
          initial.startDate ||
          this.selectedStartDate ||
          "";


        this.selectedEndDate =
          initial.endDate ||
          this.selectedEndDate ||
          "";


        this.pendingStartDate =
          "";


        this.description.textContent =
          "Select the first date, then select the last date.";


        const selected =
          parseDate(
            this.selectedStartDate
          ) ||
          parseDate(
            this.selectedEndDate
          );


        if (selected) {

          this.currentMonth =
            new Date(
              selected.getFullYear(),
              selected.getMonth(),
              1
            );

        } else {

          const today =
            new Date();

          this.currentMonth =
            new Date(
              today.getFullYear(),
              today.getMonth(),
              1
            );
        }

      } else {

        this.selectedDate =
          initialValue ||
          this.selectedDate ||
          "";


        this.description.textContent =
          "Green dates are available. Scheduled dates are unavailable.";


        const selected =
          parseDate(
            this.selectedDate
          );


        if (selected) {

          this.currentMonth =
            new Date(
              selected.getFullYear(),
              selected.getMonth(),
              1
            );

        } else {

          const today =
            new Date();

          this.currentMonth =
            new Date(
              today.getFullYear(),
              today.getMonth(),
              1
            );
        }
      }


      this.overlay.classList.remove(
        "schedule-calendar-hidden"
      );


      document.body.classList.add(
        "schedule-calendar-open"
      );


      await this.render();
    }


    close() {

      this.overlay.classList.add(
        "schedule-calendar-hidden"
      );


      document.body.classList.remove(
        "schedule-calendar-open"
      );
    }


    async fetchMonthEvents(month) {

      const params =
        new URLSearchParams({
          month
        });


      const excludeId =
        this.getExcludeId();


      if (excludeId) {

        params.set(
          "excludeId",
          excludeId
        );
      }


      const response =
        await fetch(
          `/dashboard/calendar?${params.toString()}`
        );


      const data =
        await response.json();


      if (
        !response.ok ||
        !data.success
      ) {
        throw new Error(
          data.message ||
          "Unable to load schedule."
        );
      }


      return data.events || [];
    }


    async isRangeAvailable(
      startDate,
      endDate
    ) {

      let current =
        parseDate(startDate);


      const end =
        parseDate(endDate);


      if (
        !current ||
        !end
      ) {
        return false;
      }


      /*
       * Check every month touched
       * by the requested range.
       */
      const checkedMonths =
        new Set();


      while (
        current <= end
      ) {

        const month =
          `${
            current.getFullYear()
          }-${
            pad(
              current.getMonth() + 1
            )
          }`;


        if (
          !checkedMonths.has(
            month
          )
        ) {

          checkedMonths.add(
            month
          );


          const events =
            await this.fetchMonthEvents(
              month
            );


          const conflict =
            events.some(
              (event) => {

                return (
                  event.start_date <=
                    endDate &&
                  event.end_date >=
                    startDate
                );
              }
            );


          if (conflict) {
            return false;
          }
        }


        current.setMonth(
          current.getMonth() + 1,
          1
        );
      }


      return true;
    }


    async render() {

      const year =
        this.currentMonth
          .getFullYear();


      const monthIndex =
        this.currentMonth
          .getMonth();


      const month =
        `${year}-${pad(
          monthIndex + 1
        )}`;


      this.monthLabel.textContent =
        `${
          MONTH_NAMES[
            monthIndex
          ]
        } ${year}`;


      this.grid.innerHTML = `
        <div class="schedule-calendar-loading">
          Loading schedule...
        </div>
      `;


      this.errorBox.textContent =
        "";


      try {

        const events =
          await this.fetchMonthEvents(
            month
          );


        this.drawCalendar(
          year,
          monthIndex,
          events
        );

      } catch (error) {

        console.error(
          "CALENDAR ERROR:",
          error
        );


        this.grid.innerHTML =
          "";


        this.errorBox.textContent =
          error.message ||
          "Unable to load schedule.";
      }
    }


    drawCalendar(
      year,
      monthIndex,
      events
    ) {

      this.grid.innerHTML =
        "";


      const eventsByDate =
        new Map();


      /*
       * Convert every schedule range
       * into individual busy dates.
       */
      events.forEach(
        (event) => {

          const start =
            parseDate(
              event.start_date
            );


          const end =
            parseDate(
              event.end_date
            );


          if (
            !start ||
            !end
          ) {
            return;
          }


          const current =
            new Date(start);


          while (
            current <= end
          ) {

            const date =
              toDateString(
                current
              );


            if (
              !eventsByDate.has(
                date
              )
            ) {
              eventsByDate.set(
                date,
                []
              );
            }


            eventsByDate
              .get(date)
              .push(event);


            current.setDate(
              current.getDate() + 1
            );
          }
        }
      );


      const firstDay =
        new Date(
          year,
          monthIndex,
          1
        ).getDay();


      const totalDays =
        new Date(
          year,
          monthIndex + 1,
          0
        ).getDate();


      for (
        let index = 0;
        index < firstDay;
        index += 1
      ) {

        const blank =
          document.createElement(
            "div"
          );


        blank.className =
          "schedule-calendar-day schedule-calendar-day-empty";


        this.grid.appendChild(
          blank
        );
      }


      const today =
        toDateString(
          new Date()
        );


      for (
        let day = 1;
        day <= totalDays;
        day += 1
      ) {

        const date =
          `${year}-${pad(
            monthIndex + 1
          )}-${pad(day)}`;


        const dateEvents =
          eventsByDate.get(
            date
          ) || [];


        const isBusy =
          dateEvents.length > 0;


        const isPast =
          date < today;


        const isSingleSelected =
          !this.rangeSelection &&
          this.selectedDate ===
            date;


        const isCompletedRange =
          this.rangeSelection &&
          this.selectedStartDate &&
          this.selectedEndDate &&
          date >=
            this.selectedStartDate &&
          date <=
            this.selectedEndDate;


        const isPendingStart =
          this.rangeSelection &&
          this.pendingStartDate ===
            date;


        const button =
          document.createElement(
            "button"
          );


        button.type =
          "button";


        button.className =
          "schedule-calendar-day";


        const number =
          document.createElement(
            "span"
          );


        number.className =
          "schedule-calendar-day-number";


        number.textContent =
          String(day);


        button.appendChild(
          number
        );


        const status =
          document.createElement(
            "span"
          );


        status.className =
          "schedule-calendar-day-status";


        if (isPast) {

          button.classList.add(
            "schedule-calendar-day-past"
          );

          status.textContent =
            "Past";

        } else if (isBusy) {

          button.classList.add(
            "schedule-calendar-day-busy"
          );

          status.textContent =
            dateEvents[0]
              .activity_name ||
            "Scheduled";


          button.title =
            dateEvents
              .map(
                (event) => {

                  let text =
                    event.activity_name ||
                    "Scheduled";


                  if (event.time) {
                    text +=
                      ` — ${event.time}`;
                  }


                  return text;
                }
              )
              .join("\n");

        } else {

          button.classList.add(
            "schedule-calendar-day-available"
          );

          status.textContent =
            "Available";
        }


        if (
          isSingleSelected ||
          isCompletedRange ||
          isPendingStart
        ) {

          button.classList.add(
            "schedule-calendar-day-selected"
          );
        }


        button.appendChild(
          status
        );


        if (
          this.selectable &&
          !isPast &&
          !isBusy
        ) {

          button.addEventListener(
            "click",
            async () => {

              /*
               * Normal one-date selection.
               */
              if (
                !this.rangeSelection
              ) {

                this.selectedDate =
                  date;


                if (this.onSelect) {
                  this.onSelect(
                    date
                  );
                }


                this.close();

                return;
              }


              /*
               * First click:
               * choose range start.
               */
              if (
                !this.pendingStartDate
              ) {

                this.pendingStartDate =
                  date;


                this.selectedStartDate =
                  "";

                this.selectedEndDate =
                  "";


                this.description.textContent =
                  "Start date selected. Now select the last date.";


                this.drawCalendar(
                  year,
                  monthIndex,
                  events
                );

                return;
              }


              /*
               * Second click:
               * determine earlier/later date.
               */
              let startDate =
                this.pendingStartDate;


              let endDate =
                date;


              if (
                endDate <
                startDate
              ) {

                const temporary =
                  startDate;

                startDate =
                  endDate;

                endDate =
                  temporary;
              }


              button.disabled =
                true;


              this.errorBox.textContent =
                "";


              try {

                const available =
                  await this
                    .isRangeAvailable(
                      startDate,
                      endDate
                    );


                if (!available) {

                  this.errorBox.textContent =
                    "The selected range contains a scheduled date. Please choose another range.";

                  button.disabled =
                    false;

                  return;
                }


                this.selectedStartDate =
                  startDate;


                this.selectedEndDate =
                  endDate;


                this.pendingStartDate =
                  "";


                if (
                  this.onSelectRange
                ) {

                  this.onSelectRange(
                    startDate,
                    endDate
                  );
                }


                this.close();

              } catch (error) {

                console.error(
                  "DATE RANGE CHECK ERROR:",
                  error
                );


                this.errorBox.textContent =
                  "Unable to check the selected date range.";


                button.disabled =
                  false;
              }
            }
          );

        } else if (
          this.selectable
        ) {

          button.disabled =
            true;
        }


        this.grid.appendChild(
          button
        );
      }
    }
  }


  window.ScheduleCalendar =
    ScheduleCalendar;

})();