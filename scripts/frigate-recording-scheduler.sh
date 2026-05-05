#!/bin/sh
set -eu

MQTT_HOST="${MQTT_HOST:-mqtt}"
MQTT_PORT="${MQTT_PORT:-1883}"
CAMERAS="${FRIGATE_CAMERAS:-kitchen,living}"
START_HOUR="${RECORDING_START_HOUR:-9}"
END_HOUR="${RECORDING_END_HOUR:-19}"
DAYS="${RECORDING_DAYS:-1,2,3,4,5,6}"
CHECK_SECONDS="${SCHEDULE_CHECK_SECONDS:-60}"

state=""

is_recording_window() {
  day="$(date +%u)"
  hour="$(date +%H | sed 's/^0//')"
  [ -n "$hour" ] || hour=0

  echo ",$DAYS," | grep -q ",$day," || return 1
  [ "$hour" -ge "$START_HOUR" ] && [ "$hour" -lt "$END_HOUR" ]
}

publish_state() {
  desired="$1"
  old_ifs="$IFS"
  IFS=","
  for camera in $CAMERAS; do
    camera="$(echo "$camera" | xargs)"
    [ -n "$camera" ] || continue
    mosquitto_pub -h "$MQTT_HOST" -p "$MQTT_PORT" -t "frigate/$camera/recordings/set" -m "$desired" -r
    echo "Set Frigate recording $desired for $camera"
  done
  IFS="$old_ifs"
}

echo "Frigate recording scheduler started: cameras=$CAMERAS days=$DAYS hours=$START_HOUR-$END_HOUR"

while true; do
  if is_recording_window; then
    desired="ON"
  else
    desired="OFF"
  fi

  if [ "$desired" != "$state" ]; then
    publish_state "$desired"
    state="$desired"
  fi

  sleep "$CHECK_SECONDS"
done

