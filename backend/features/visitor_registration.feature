Feature: Visitor Registration and Recognition
  As a gate security assistant
  I want to register new visitors and recognize returning ones on the same day
  So that the entry process is secure and efficient

  Scenario: Register a new visitor for the first time
    Given a new visitor arrives at the gate
    When they provide their name "John Doe" and mobile "9876543210"
    And they are visiting resident "Kavita Kawale"
    Then the system should capture a photo and upload it
    And a visitor log should be created for today
    And the resident should be notified
    And the assistant should clear its session memory after success

  Scenario: Recognize a returning visitor on the same day
    Given a visitor "Jane Smith" with mobile "9988776655" has already registered today
    When "Jane Smith" arrives again and provides the same mobile "9988776655"
    Then the system should recognize them as already registered
    And it should skip the photo capture and upload steps
    And a new visitor log should be created for this visit
    And the resident should be notified again

  Scenario: Expire registration at midnight
    Given a visitor "John Doe" registered yesterday with mobile "9876543210"
    When they arrive today and provide mobile "9876543210"
    Then the system should treat them as a new visitor
    And it should require a new photo capture and upload
