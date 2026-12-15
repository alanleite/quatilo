# Data model

No production data model changes. The tests create synthetic accounts,
artifacts and flow runs through the real API. Setup may create synthetic
execution or failed-round state in the disposable test database where no
client operation can produce it alone, using the existing PostgreSQL test
dependency. Production Studio Web still accesses Studio only through HTTP.
