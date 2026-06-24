## Prompts History

This file will be dedicated for storing all the prompts for whcih we use in the project, you do not need to read this but if you need context you may use it.

1. Prompt
I want to build out a platform that utilizes a pretrained model that specializes in 6 stem extraction in audio data , the idea is that a user can access our UI, insert a song or search for a song that
  would be in our database and then our algorothm would extract the stem layers of that song and store the stems, we can sotre the stems into cache that will be our fast emmory layer and if ot in cache we
  ocllect it from our database, we will sue supabase as the database and also utilize suapasbe s3 as the inital object storage but then document that wwe will migrate to cloudflare r2 in the future. I
  need you to create a docs/ directory and breakdown the main features of each layer and their implementation such that i can review this and iterate over the plan to execute the project successfuly.
  These layer considerations in the docs should provide overview on what model type to use  (Cnn/transformer) and why , how to integrate the model into the stack , UI design, considerations on the class
  object initialization for the songs. We will sue python for this project.
