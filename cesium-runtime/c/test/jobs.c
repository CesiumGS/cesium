/*
 * The C interface's test program (CS-1781): it links the static library and
 * runs one job of each type, through the generated header only, then checks
 * the versions and the errors a host sees. scripts/ctest.mjs builds and runs
 * it; it prints one line per check and exits nonzero on the first failure.
 */
#include "cesium_runtime.h"

#include <stdio.h>
#include <string.h>

static int failures = 0;

static void expect(int ok, const char *what, const char *detail) {
  printf("%s %s%s%s\n", ok ? "ok  " : "FAIL", what, detail ? ": " : "",
         detail ? detail : "");
  if (!ok) {
    failures++;
  }
}

/* The scale job: a borrowed column in, a result the host releases. */
static void scale_job(void) {
  const float input[4] = {1.0f, 2.0f, -4.5f, 0.25f};
  char text[256];
  cr_message error = {text, sizeof text, 0};
  cr_scale_payload payload;
  payload.version.major = CR_SCALE_PAYLOAD_VERSION_MAJOR;
  payload.version.minor = CR_SCALE_PAYLOAD_VERSION_MINOR;
  payload.values = input;
  payload.count = 4;
  payload.factor = 2.0f;

  cr_result *result = NULL;
  cr_status status = cr_scale(&payload, &result, &error);
  expect(status == CR_STATUS_OK && result != NULL, "job " CR_SCALE_JOB " runs",
         status == CR_STATUS_OK ? NULL : text);
  if (result == NULL) {
    return;
  }
  cr_column column = cr_result_column(result, CR_SCALE_OUTPUT_VALUES);
  const float *values = (const float *)column.data;
  const float want[4] = {2.0f, 4.0f, -9.0f, 0.5f};
  expect(column.kind == CR_COLUMN_F32 && column.count == 4 && values != NULL &&
             memcmp(values, want, sizeof want) == 0,
         "its result column holds the scaled values", NULL);
  expect(cr_result_bytes(result) == sizeof want,
         "the result reports its bytes for the host's budget", NULL);
  expect(input[0] == 1.0f && input[3] == 0.25f,
         "the borrowed input is unchanged", NULL);
  expect(cr_result_column(result, 1).kind == CR_COLUMN_NONE,
         "a missing column is CR_COLUMN_NONE", NULL);
  cr_result_release(result);
  cr_result_release(NULL);
}

static void versions(void) {
  char text[256];
  cr_message error = {text, sizeof text, 0};
  cr_version interface_version = cr_interface_version();
  expect(interface_version.major == CR_INTERFACE_VERSION_MAJOR &&
             interface_version.minor == CR_INTERFACE_VERSION_MINOR,
         "the library's interface version is the header's", NULL);
  expect(cr_require(CR_VERSIONED_INTERFACE, NULL, interface_version, &error) ==
             CR_STATUS_OK,
         "the library reads the header's interface version", NULL);
  printf("     the runtime's release: %s\n", cr_runtime_version());

  cr_version payload_version = {0, 0};
  expect(cr_version_of(CR_VERSIONED_PAYLOAD, CR_SCALE_JOB, &payload_version,
                       &error) == CR_STATUS_OK &&
             payload_version.major == CR_SCALE_PAYLOAD_VERSION_MAJOR &&
             payload_version.minor == CR_SCALE_PAYLOAD_VERSION_MINOR,
         "the library reports the scale payload's version", NULL);

  cr_version newer = {CR_INTERFACE_VERSION_MAJOR, CR_INTERFACE_VERSION_MINOR + 1};
  expect(cr_require(CR_VERSIONED_INTERFACE, NULL, newer, &error) ==
                 CR_STATUS_REFUSED_VERSION &&
             strstr(text, "the C interface") != NULL,
         "a newer interface minor version is refused by name", text);

  cr_version other = {CR_SCALE_PAYLOAD_VERSION_MAJOR + 1, 0};
  expect(cr_require(CR_VERSIONED_PAYLOAD, CR_SCALE_JOB, other, &error) ==
                 CR_STATUS_REFUSED_VERSION &&
             strstr(text, "`cesium-runtime:scale`") != NULL,
         "another payload major version is refused by name", text);

  expect(cr_require(CR_VERSIONED_LANGUAGE, "3d-tiles-style", newer, &error) ==
                 CR_STATUS_REFUSED_VERSION &&
             strstr(text, "`3d-tiles-style`") != NULL,
         "an unknown styling language is refused by name", text);

  cr_version layout_version = {9, 9};
  expect(cr_version_of(CR_VERSIONED_LAYOUT, CR_BILLBOARD_LAYOUT, &layout_version,
                       &error) == CR_STATUS_OK &&
             layout_version.major == CR_BILLBOARD_LAYOUT_VERSION_MAJOR &&
             layout_version.minor == CR_BILLBOARD_LAYOUT_VERSION_MINOR,
         "the library reports the billboard record's version", NULL);
  cr_version newer_decal = {CR_DECAL_LAYOUT_VERSION_MAJOR,
                            CR_DECAL_LAYOUT_VERSION_MINOR + 1};
  expect(cr_require(CR_VERSIONED_LAYOUT, CR_DECAL_LAYOUT, newer_decal, &error) ==
                 CR_STATUS_REFUSED_VERSION &&
             strstr(text, "`cesium-runtime:decal`") != NULL,
         "a newer decal record minor version is refused by name", text);
}

static void errors(void) {
  char text[256];
  cr_message error = {text, sizeof text, 0};
  cr_result *result = (cr_result *)&error; /* not null, to see it cleared */
  const float input[1] = {1.0f};
  cr_scale_payload payload;
  payload.version.major = CR_SCALE_PAYLOAD_VERSION_MAJOR + 1;
  payload.version.minor = 0;
  payload.values = input;
  payload.count = 1;
  payload.factor = 2.0f;
  expect(cr_scale(&payload, &result, &error) == CR_STATUS_REFUSED_VERSION &&
             result == NULL,
         "a job refuses a payload of another major version, and leaves no result",
         text);

  payload.version.major = CR_SCALE_PAYLOAD_VERSION_MAJOR;
  payload.values = NULL;
  expect(cr_scale(&payload, &result, &error) == CR_STATUS_BAD_ARGUMENT,
         "a job refuses a null column", text);

  char small[8];
  cr_message short_room = {small, sizeof small, 0};
  cr_scale(NULL, &result, &short_room);
  expect(strlen(small) == sizeof small - 1 && short_room.length > sizeof small,
         "a message cut short ends in a NUL and reports its whole length",
         small);
}

int main(void) {
  scale_job();
  versions();
  errors();
  if (failures > 0) {
    printf("%d check(s) failed\n", failures);
    return 1;
  }
  printf("all checks passed\n");
  return 0;
}
